// As ferramentas do Sushi-sensei: o schema (zod, que vira o JSON Schema do modelo) e o executor.
// `ctx` = {db, aluno, cfg, saida}: o aluno vem do envelope assinado, nunca do modelo. `saida.cartao` é
// por onde o cartão pedido no turno chega à resposta (a rota o transforma na imagem).

import { z } from "zod";
import { log } from "../lib/log.js";
import { CARTAO, TIPOS_DE_CARTAO } from "./cartao.js";
import { resumoDoProgresso } from "./trilha.js";
import { configurarLicao, criarCartao, jaEnsinado } from "../servicos/sushi/alunos.js";

const ERROS = Object.freeze({
  DADOS_INVALIDOS: "Dados inválidos.",
  SEM_LINK: "O envio de imagem não está configurado. Diga que agora não dá para mandar o cartão e responda por texto.",
  NADA_A_ATUALIZAR: "Diga o que mudar: pausar, retomar ou a hora.",
  FERRAMENTA_DESCONHECIDA: "Ferramenta desconhecida.",
  ERRO_INTERNO: "Não deu para concluir agora.",
});

const FERRAMENTAS = {
  enviar_cartao: {
    descricao: "Monta um flash card e o envia como IMAGEM junto da sua resposta de texto. Um por resposta: chamar de novo troca o cartão. " +
      "O destaque é o que se estuda (um kana, um kanji ou uma palavra curta); o resto é a leitura, o significado e, se couber, um exemplo e uma dica.",
    schema: CARTAO.extend({ tipo: z.enum(TIPOS_DE_CARTAO.filter((t) => t !== "INTRO")) }),
    executar: async (ctx, dado) => {
      if (!ctx.cfg.urlPublica) return { erro: "SEM_LINK" };
      const { token, conteudo } = await criarCartao(ctx.db, ctx.aluno.id, dado);
      ctx.saida.cartao = { token, legenda: `${conteudo.destaque}: ${conteudo.significado}` };
      return { cartao: "pronto: vai como imagem junto desta resposta. Escreva só um texto curto para acompanhar." };
    },
  },
  ver_progresso: {
    descricao: "Onde o aluno está na trilha: lições recebidas, hiragana, katakana, kanji já vistos e as últimas palavras do dia.",
    schema: z.object({}),
    executar: async (ctx) => {
      const { palavras } = await jaEnsinado(ctx.db, ctx.aluno.id, 30);
      return { ...resumoDoProgresso(ctx.aluno.passo), ultimas_palavras_do_dia: palavras };
    },
  },
  configurar_licao: {
    descricao: "Pausa ou retoma a lição diária, ou muda a hora em que ela sai (horário de Brasília).",
    schema: z.object({
      pausar: z.boolean().optional().describe("true pausa, false retoma."),
      hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional().describe("HH:MM, 24 horas."),
    }),
    executar: async (ctx, { pausar, hora }) => {
      if (pausar === undefined && hora === undefined) return { erro: "NADA_A_ATUALIZAR" };
      const a = await configurarLicao(ctx.db, ctx.aluno.id, { pausada: pausar, hora });
      if (!a) return { erro: "ERRO_INTERNO" };
      ctx.aluno = a;
      return { licao_diaria: a.pausada ? "pausada" : `todo dia às ${a.hora_licao ?? ctx.cfg.horaLicao}` };
    },
  },
};

export const FERRAMENTAS_CLAUDE = Object.freeze(Object.entries(FERRAMENTAS).map(([name, f]) => {
  const { $schema, ...input_schema } = z.toJSONSchema(f.schema);
  return Object.freeze({ name, description: f.descricao, input_schema });
}));

/** Roda uma ferramenta. Nunca lança: devolve {ok, resultado} e o modelo lê o erro. */
export async function rodarFerramenta(ctx, nome, entrada) {
  const falha = (codigo, extra) => ({ ok: false, resultado: { codigo, erro: ERROS[codigo] ?? ERROS.ERRO_INTERNO, ...extra } });
  const f = Object.hasOwn(FERRAMENTAS, nome) ? FERRAMENTAS[nome] : null;
  if (!f) return falha("FERRAMENTA_DESCONHECIDA");
  const v = f.schema.safeParse(entrada ?? {});
  if (!v.success) return falha("DADOS_INVALIDOS", { campos: [...new Set(v.error.issues.map((i) => i.path.join(".") || i.code))].slice(0, 12) });
  try {
    const { erro, ...r } = await f.executar(ctx, v.data);
    return erro ? falha(erro, r) : { ok: true, resultado: r };
  } catch (err) {
    log.erro("SUSHI_FERRAMENTA_ERRO", { ferramenta: nome, erro: err?.name, pg_codigo: /^[0-9A-Z]{5}$/.test(err?.code ?? "") ? err.code : undefined });
    return falha("ERRO_INTERNO");
  }
}

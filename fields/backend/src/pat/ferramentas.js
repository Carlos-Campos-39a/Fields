// As ferramentas da Pat: o schema (zod, que vira o JSON Schema do modelo) e o executor de cada uma.
// `ctx` = {db, config, contato, agora, vistos}: o contato vem do envelope assinado, nunca do modelo —
// nenhuma ferramenta aceita id de contato, então não há como pedir dados de outra pessoa.

import { z } from "zod";
import { hojeISO } from "../lib/datas.js";
import { log } from "../lib/log.js";
import { RESTRICOES, DATA, TIPOS_LOCAL } from "./dominio.js";
import { ORDENACOES, ranquear } from "./ranking.js";
import { entregarCupom, listarDicas, listarLocais, obterLocal } from "../servicos/pat/catalogo.js";
import {
  avaliar, criteriosDoPerfil, favoritar, historicoDoContato, linkDoContato, posicaoDoContato, registrarInteracao, salvarPreferencias,
} from "../servicos/pat/contatos.js";

const ERROS = Object.freeze({
  NAO_ENCONTRADO: "Esse local não existe no catálogo (ou saiu dele). Busque de novo antes de responder.",
  SEM_CUPOM: "Não há cupom disponível para este local agora.",
  ARGUMENTOS_INVALIDOS: "Argumentos inválidos.",
  FERRAMENTA_DESCONHECIDA: "Ferramenta desconhecida.",
  LINK_INDISPONIVEL: "O link pessoal não está disponível no momento.",
  ERRO_INTERNO: "Não deu para concluir agora.",
});

const PRECO = { 1: "$", 2: "$$", 3: "$$$", 4: "$$$$" };
const localId = z.string().max(64).describe("O id do local, como veio de buscar_locais ou do contexto.");

/** O que o modelo vê de um local. Campo vazio não vai: ausência é "não sei", e ele não deve preencher. */
function resumir(l) {
  const r = {
    id: l.id, nome: l.nome, tipo: l.tipo, cozinha: l.cozinha, bairro: l.bairro, cidade: l.cidade, endereco: l.endereco,
    distancia_km: l.distancia_km === null || l.distancia_km === undefined ? null : Math.round(l.distancia_km * 10) / 10,
    faixa_preco: PRECO[l.faixa_preco], preco_medio_por_pessoa: l.preco_medio === null ? null : `R$ ${l.preco_medio}`,
    nota: l.nota === null ? null : Math.round(l.nota * 10) / 10, avaliacoes: l.avaliacoes || null, tem_cupom: l.tem_cupom,
    tags: l.tags?.length ? l.tags : null, atende: l.restricoes?.length ? l.restricoes : null, horario: l.horario,
    data: l.data_evento, hora: l.hora_evento, mapa: l.maps_url, descricao: l.descricao,
  };
  return Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null && v !== undefined));
}

const lembrar = (ctx, l) => ctx.vistos.set(l.id, l.nome);

const FERRAMENTAS = {
  buscar_locais: {
    descricao: "Busca restaurantes, bares e festas do catálogo, já ordenados para esta pessoa. As restrições alimentares " +
      "salvas dela entram sozinhas. A localização compartilhada, se for atual, dá a distância. `relaxou` lista os critérios " +
      "que não tinham resultado e foram abandonados: avise a pessoa quando vier algum.",
    schema: z.strictObject({
      tipo: z.enum(TIPOS_LOCAL).optional(),
      cozinha: z.string().max(60).optional().describe("Cozinha ou estilo: japonesa, pizza, samba, sertanejo…"),
      bairro: z.string().max(80).optional().describe("Só quando a pessoa nomeia o bairro. Para 'perto de mim', omita."),
      cidade: z.string().max(80).optional(),
      raio_km: z.number().positive().max(100).optional().describe("Só com localização atual."),
      orcamento_por_pessoa: z.number().positive().optional().describe("Teto em reais, por pessoa."),
      restricoes: z.array(z.enum(RESTRICOES)).optional().describe("As deste pedido, além das salvas."),
      preferencias: z.array(z.string().max(40)).max(6).optional().describe("Desejos que pesam sem eliminar: ao ar livre, romântico, saudável…"),
      data: z.string().regex(DATA).optional().describe("AAAA-MM-DD, para festas de um dia certo."),
      ordenar_por: z.enum(ORDENACOES).optional().describe("Use distancia quando a pessoa pede o mais perto."),
      para_outra_pessoa: z.boolean().optional().describe("true ignora as preferências e restrições salvas."),
    }),
    async executar(ctx, a) {
      const { situacao, posicao } = posicaoDoContato(ctx.contato, ctx.agora);
      const perfil = a.para_outra_pessoa ? { hoje: hojeISO(ctx.agora) } : { ...criteriosDoPerfil(ctx.contato), hoje: hojeISO(ctx.agora) };
      const criterios = {
        ...perfil,
        tipo: a.tipo, cozinha: a.cozinha, bairro: a.bairro, cidade: a.cidade, raio_km: a.raio_km, data: a.data, ordenar_por: a.ordenar_por,
        posicao,
        orcamento: a.orcamento_por_pessoa ?? perfil.orcamento,
        restricoes: [...new Set([...(perfil.restricoes ?? []), ...(a.restricoes ?? [])])],
        preferencias: [...new Set([...(perfil.preferencias ?? []), ...(a.preferencias ?? [])])],
      };
      const r = ranquear(await listarLocais(ctx.db, { soAtivos: true }), criterios);
      r.locais.forEach((l) => lembrar(ctx, l));
      const pedido = Object.fromEntries(Object.entries(a).filter(([k]) => k !== "para_outra_pessoa"));
      await registrarInteracao(ctx.db, ctx.contato.id, "BUSCA", { dados: { ...pedido, total: r.total } });
      return {
        localizacao: situacao, total: r.total, relaxou: r.relaxou,
        filtros_aplicados: { restricoes: criterios.restricoes, orcamento: criterios.orcamento ?? null },
        locais: r.locais.map(resumir),
      };
    },
  },
  detalhes_local: {
    descricao: "Tudo sobre um local: endereço, horário, contato, comentários de quem foi e os cupons disponíveis.",
    schema: z.strictObject({ local_id: localId }),
    async executar(ctx, a) {
      const r = await obterLocal(ctx.db, a.local_id, { soAtivos: true });
      if (!r.ok) return { erro: r.motivo };
      lembrar(ctx, r.valor);
      return {
        ...resumir(r.valor), telefone: r.valor.telefone ?? undefined, instagram: r.valor.instagram ?? undefined,
        comentarios: r.valor.lista_comentarios.filter((c) => c.texto).slice(0, 8).map(({ autor, nota, texto }) => ({ autor, nota, texto })),
        cupons: r.valor.cupons.filter((k) => k.valido).map(({ beneficio, descricao, validade }) => ({ beneficio, descricao, validade })),
      };
    },
  },
  entregar_cupom: {
    descricao: "Entrega à pessoa o cupom de um local e devolve o código. Use só quando ela quer o cupom: cada entrega conta no limite.",
    schema: z.strictObject({ local_id: localId }),
    async executar(ctx, a) {
      const r = await entregarCupom(ctx.db, ctx.contato.id, a.local_id);
      if (!r.ok) return { erro: r.motivo };
      const { codigo, beneficio, descricao, validade, repetido } = r.valor;
      return { codigo, beneficio, descricao, validade, ja_tinha: repetido };
    },
  },
  salvar_preferencias: {
    descricao: "Guarda o que a pessoa contou sobre si, para as próximas buscas. Só o que ela disse; nunca deduza restrição " +
      "alimentar. As listas substituem as salvas: mande a lista inteira. null apaga.",
    schema: z.strictObject({
      restricoes: z.array(z.enum(RESTRICOES)).nullable().optional(),
      gostos: z.array(z.string().max(40)).max(12).nullable().optional().describe("Cozinhas e estilos de que gosta."),
      orcamento: z.number().positive().nullable().optional().describe("Quanto costuma gastar por pessoa, em reais."),
      bairro: z.string().max(80).nullable().optional().describe("Onde mora ou costuma sair."),
    }),
    async executar(ctx, a) {
      ctx.contato = await salvarPreferencias(ctx.db, ctx.contato.id, a);
      return { salvo: true, preferencias: ctx.contato.preferencias, bairro: ctx.contato.bairro };
    },
  },
  registrar_avaliacao: {
    descricao: "Registra a nota (1 a 5) e o comentário da pessoa sobre um lugar aonde ela foi. O comentário fica visível para os " +
      "outros com o primeiro nome dela. Só com a nota dita por ela.",
    schema: z.strictObject({ local_id: localId, nota: z.number().int().min(1).max(5), comentario: z.string().max(600).optional() }),
    async executar(ctx, a) {
      const r = await avaliar(ctx.db, ctx.contato, a.local_id, a);
      return r.ok ? r.valor : { erro: r.motivo };
    },
  },
  favoritar: {
    descricao: "Põe um local nos favoritos da pessoa, ou tira (favorito: false).",
    schema: z.strictObject({ local_id: localId, favorito: z.boolean().optional() }),
    async executar(ctx, a) {
      const r = await favoritar(ctx.db, ctx.contato.id, a.local_id, a.favorito ?? true);
      return r.ok ? r.valor : { erro: r.motivo };
    },
  },
  meu_historico: {
    descricao: "O que esta pessoa já fez: indicações recebidas, favoritos, cupons e avaliações, do mais novo ao mais antigo.",
    schema: z.strictObject({}),
    async executar(ctx) {
      const h = await historicoDoContato(ctx.db, ctx.contato.id, { tipos: ["INDICACAO", "FAVORITO", "CUPOM", "AVALIACAO"], limite: 30 });
      return { historico: h.map((i) => ({
        tipo: i.tipo, local_id: i.local_id, local: i.local_nome, em: hojeISO(new Date(i.criado_em)), nota: i.dados?.nota, cupom: i.cupom ?? undefined,
      })) };
    },
  },
  buscar_dicas: {
    descricao: "Dicas da casa sobre bairros, festas e programas (vestimenta, melhor horário, como chegar…).",
    schema: z.strictObject({ busca: z.string().max(80).optional(), bairro: z.string().max(80).optional() }),
    async executar(ctx, a) {
      const dicas = await listarDicas(ctx.db, { ...a, bairro: a.bairro ?? ctx.contato.bairro, soAtivas: true, limite: 5 });
      return { dicas: dicas.map(({ titulo, texto, bairro, local_nome }) => ({ titulo, texto, bairro, local: local_nome })) };
    },
  },
  link_da_plataforma: {
    descricao: "O link pessoal da pessoa: histórico, favoritos, cupons e dicas dela numa página. Mande quando ela pedir para ver o que já fez.",
    schema: z.strictObject({}),
    async executar(ctx) {
      const link = linkDoContato(ctx.config, ctx.contato);
      return link ? { link } : { erro: "LINK_INDISPONIVEL" };
    },
  },
};

/** As ferramentas no formato da Messages API. Congeladas por processo: o prefixo em cache não muda. */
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
  if (!v.success) return falha("ARGUMENTOS_INVALIDOS", { campos: v.error.issues.map((i) => i.path.join(".") || i.code) });
  try {
    const r = await f.executar(ctx, v.data);
    return r.erro ? falha(r.erro) : { ok: true, resultado: r };
  } catch (err) {
    log.erro("PAT_FERRAMENTA_ERRO", { ferramenta: nome, erro: err?.name, pg_codigo: /^[0-9A-Z]{5}$/.test(err?.code ?? "") ? err.code : undefined });
    return falha("ERRO_INTERNO");
  }
}

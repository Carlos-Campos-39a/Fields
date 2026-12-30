// As ferramentas do Papa-léguas: o schema (zod, que vira o JSON Schema do modelo) e o executor.
// `ctx` = {db, corredor, agora, hoje}: o corredor vem do envelope assinado, nunca do modelo — nenhuma
// ferramenta aceita id de corredor, então não há como mexer nos dados de outra pessoa.
//
// O que volta ao modelo já vem escrito ("8.2 km", "5:30/km"): ele repete, não calcula.

import { z } from "zod";
import { somarDias } from "../lib/datas.js";
import { log } from "../lib/log.js";
import {
  DATA, DOR_NOVA, PERFIL, PLANO_NOVO, SESSAO_EDICAO, TENIS_NOVO, TREINO_EDICAO, TREINO_NOVO, duracaoEmTexto, km, ritmoDe, ritmoEmTexto,
} from "./dominio.js";
import { salvarPerfil } from "../servicos/papa/corredores.js";
import { apagarTreino, corrigirTreino, registrarTreino } from "../servicos/papa/treinos.js";
import { apagarSessao, editarSessao, salvarPlano } from "../servicos/papa/planos.js";
import { criarTenis, editarDor, editarTenis, registrarDor } from "../servicos/papa/cuidados.js";
import { lerPanorama } from "../servicos/papa/panorama.js";

const ERROS = Object.freeze({
  NAO_ENCONTRADO: "Isso não existe (ou já saiu). Confira o id no contexto ou busque de novo.",
  DADOS_INVALIDOS: "Dados inválidos.",
  DATA_FUTURA: "O treino está com data no futuro. Confira o dia com a pessoa.",
  SEM_MEDIDA: "Falta a distância ou o tempo. Pergunte à pessoa.",
  RITMO_IMPLAUSIVEL: "Distância e tempo dão um ritmo impossível: um dos dois foi entendido errado. Confirme com a pessoa.",
  POSSIVEL_DUPLICADO: "Já há um treino igual nesse dia (treino_id). Se a pessoa fez mesmo dois, repita com confirmar: true; se não, está registrado.",
  NADA_A_ATUALIZAR: "Nada para mudar.",
  FERRAMENTA_DESCONHECIDA: "Ferramenta desconhecida.",
  ERRO_INTERNO: "Não deu para concluir agora.",
});

const limpo = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== false));
const emKm = (m) => (m === null || m === undefined ? null : `${km(m)} km`);
const porCento = (f) => (f === null ? null : `${Math.round(f * 100)}%`);

const treinoParaModelo = (t) => limpo({
  id: t.id, data: t.data, hora: t.hora, tipo: t.tipo, distancia: emKm(t.distancia_m), tempo: duracaoEmTexto(t.duracao_s),
  ritmo: ritmoEmTexto(ritmoDe(t)), fc_media: t.fc_media, elevacao_m: t.elevacao_m, esforco: t.esforco, sensacao: t.sensacao, observacao: t.observacao,
});
export const sessaoParaModelo = (s) => limpo({
  id: s.id, data: s.data, tipo: s.tipo, distancia: emKm(s.distancia_m), tempo: duracaoEmTexto(s.duracao_s), ritmo_alvo: ritmoEmTexto(s.ritmo_s),
  descricao: s.descricao, situacao: s.status,
});
export const tenisParaModelo = (t) => limpo({
  id: t.id, nome: t.nome, rodou: `${t.km} km`, limite: `${t.limite_km} km`, principal: t.principal, aposentado: t.aposentado,
  aviso: t.aposentado ? null : t.uso >= 1 ? "passou do limite" : t.uso >= 0.9 ? "perto do limite" : null,
});
const valorDoRecorde = (r, v) => (r.unidade === "m" ? emKm(v) : ritmoEmTexto(v));
const recordeParaModelo = (r) => limpo({
  recorde: r.rotulo, valor: valorDoRecorde(r, r.valor), data: r.data, anterior: r.anterior === undefined ? null : valorDoRecorde(r, r.anterior),
});
export const semanaParaModelo = (s) => limpo({
  de: s.inicio, ate: s.fim, treinos: s.treinos, rodou: emKm(s.distancia_m), sessoes_do_plano: s.planejadas || null,
  sessoes_feitas: s.planejadas ? s.cumpridas : null, distancia_do_plano: s.planejado_m ? emKm(s.planejado_m) : null, aderencia: porCento(s.aderencia),
});
const medalha = (c) => ({ nome: c.nome, por: c.descricao });

const desfechoParaModelo = (d) => limpo({
  treino: treinoParaModelo(d.treino),
  sessao_do_plano: d.sessao ? sessaoParaModelo(d.sessao) : "nenhuma",
  tenis: d.tenis ? tenisParaModelo(d.tenis) : null,
  recordes_batidos: d.recordes.length ? d.recordes.map(recordeParaModelo) : null,
  medalhas_novas: d.conquistas.length ? d.conquistas.map(medalha) : null,
  semana: semanaParaModelo(d.semana),
  sequencia_semanas: d.sequencia.atual,
});

/** Resultado de serviço → o que a ferramenta devolve. */
const seOk = (r, montar) => (r.ok ? montar(r.valor) : { erro: r.motivo, ...limpo({ campos: r.campos, treino_id: r.treino_id }) });
const id = (o) => z.string().min(1).max(64).describe(o);
const periodo = { de: z.string().regex(DATA).optional(), ate: z.string().regex(DATA).optional() };
const panorama = (ctx) => lerPanorama(ctx.db, ctx.corredor, ctx.hoje);

const FERRAMENTAS = {
  registrar_treino: {
    descricao: "Grava um treino que a pessoa FEZ. Devolve a sessão do plano que ele cumpriu, planejado e feito, recordes, medalhas, a semana e o " +
      "tênis. Basta a distância ou o tempo: com um dos dois, grave já e depois pergunte o que faltou.",
    schema: TREINO_NOVO.extend({ confirmar: z.boolean().optional().describe("true só depois de a pessoa confirmar que são dois treinos iguais.") }),
    executar: async (ctx, { confirmar, ...dados }) =>
      seOk(await registrarTreino(ctx.db, ctx.corredor.id, dados, { hoje: ctx.hoje, origem: "CHAT", confirmar }), desfechoParaModelo),
  },
  corrigir_treino: {
    descricao: "Corrige ou completa um treino já gravado. Só os campos que mudam; null apaga.",
    schema: TREINO_EDICAO.extend({ treino_id: id("O id do treino.") }),
    executar: async (ctx, { treino_id, ...dados }) =>
      seOk(await corrigirTreino(ctx.db, ctx.corredor.id, treino_id, dados, { hoje: ctx.hoje }), desfechoParaModelo),
  },
  apagar_treino: {
    descricao: "Apaga um treino gravado por engano. Só quando a pessoa pedir.",
    schema: z.strictObject({ treino_id: id("O id do treino.") }),
    executar: async (ctx, a) => seOk(await apagarTreino(ctx.db, ctx.corredor.id, a.treino_id, { hoje: ctx.hoje }), (t) => ({ apagado: treinoParaModelo(t) })),
  },
  listar_treinos: {
    descricao: "Os treinos gravados, do mais novo ao mais antigo (até 40). Sem período, os últimos 30 dias.",
    schema: z.strictObject(periodo),
    async executar(ctx, a) {
      const de = a.de ?? somarDias(a.ate ?? ctx.hoje, -30);
      const todos = (await panorama(ctx)).treinos.filter((t) => t.data >= de && t.data <= (a.ate ?? ctx.hoje)).reverse();
      return { de, total: todos.length, treinos: todos.slice(0, 40).map(treinoParaModelo) };
    },
  },
  salvar_plano: {
    descricao: "Grava o plano de treino que a PESSOA ditou, colou ou recebeu do treinador, sessão por sessão, sem acrescentar nem ajustar nada. " +
      "Dia de descanso não é sessão. Na `descricao`, o treino como ela escreveu.",
    schema: PLANO_NOVO,
    executar: async (ctx, a) => seOk(await salvarPlano(ctx.db, ctx.corredor.id, a, { hoje: ctx.hoje }), (r) => ({
      plano: limpo({ nome: r.plano.nome, objetivo: r.plano.objetivo, prova: r.plano.prova_data }),
      sessoes_gravadas: r.gravadas, ...limpo({ sessoes_trocadas: r.trocadas || null }),
      primeira: r.sessoes[0]?.data, ultima: r.sessoes.at(-1)?.data, total_no_plano: r.sessoes.length,
    })),
  },
  ver_plano: {
    descricao: "As sessões do plano com a situação de cada uma (FEITA, PARCIAL, PERDIDA, HOJE, FUTURA). Sem período, da semana passada a 21 dias adiante.",
    schema: z.strictObject(periodo),
    async executar(ctx, a) {
      const p = await panorama(ctx);
      const de = a.de ?? somarDias(ctx.hoje, -7);
      const ate = a.ate ?? somarDias(ctx.hoje, 21);
      const nele = p.sessoes.filter((s) => s.data >= de && s.data <= ate);
      return { plano: p.plano && limpo({ nome: p.plano.nome, objetivo: p.plano.objetivo, prova: p.plano.prova_data }), de, ate, total: nele.length,
        sessoes: nele.slice(0, 60).map((s) => ({ ...sessaoParaModelo(s), ...(s.treino ? { feito: treinoParaModelo(s.treino) } : {}) })) };
    },
  },
  mudar_sessao: {
    descricao: "Muda uma sessão do plano (dia, distância, descrição…) ou a tira dele, quando a pessoa pedir essa mudança.",
    schema: SESSAO_EDICAO.extend({ sessao_id: id("O id da sessão."), tirar: z.boolean().optional().describe("true tira a sessão do plano.") }),
    async executar(ctx, { sessao_id, tirar, ...dados }) {
      if (tirar) return seOk(await apagarSessao(ctx.db, ctx.corredor.id, sessao_id, { hoje: ctx.hoje }), (s) => ({ tirada: limpo(s) }));
      return seOk(await editarSessao(ctx.db, ctx.corredor.id, sessao_id, dados, { hoje: ctx.hoje }), (s) => ({ sessao: sessaoParaModelo(s) }));
    },
  },
  resumo: {
    descricao: "Os números da pessoa: totais, as últimas semanas com planejado e feito, sequência, recordes e medalhas (ganhas e a próxima de cada grupo).",
    schema: z.strictObject({}),
    async executar(ctx) {
      const p = await panorama(ctx);
      const proximas = new Map(p.conquistas.filter((c) => !c.ganha).reverse().map((c) => [c.grupo, c]));
      return {
        totais: limpo({ treinos: p.totais.treinos, distancia: emKm(p.totais.distancia_m), tempo: duracaoEmTexto(p.totais.duracao_s), ritmo_medio: ritmoEmTexto(p.totais.ritmo_medio_s) }),
        semanas: p.semanas.slice(-6).map(semanaParaModelo),
        sequencia: { semanas: p.sequencia.atual, melhor: p.sequencia.melhor, dias_seguidos: p.sequencia.dias },
        recordes: p.recordes.map(recordeParaModelo),
        medalhas: p.conquistas.filter((c) => c.ganha).map((c) => c.nome),
        proximas_medalhas: [...proximas.values()].map((c) => ({ ...medalha(c), progresso: c.unidade === "m" ? `${km(c.atual)} de ${km(c.alvo)} km` : `${c.atual} de ${c.alvo}` })),
      };
    },
  },
  registrar_dor: {
    descricao: "Anota uma dor ou lesão que a pessoa contou. Se ela já está aberta no contexto, use atualizar_dor.",
    schema: DOR_NOVA,
    executar: async (ctx, a) => seOk(await registrarDor(ctx.db, ctx.corredor.id, a, { hoje: ctx.hoje }), (d) => ({ dor: limpo(d) })),
  },
  atualizar_dor: {
    descricao: "Atualiza uma dor aberta, ou a encerra (passou: true) quando a pessoa diz que passou.",
    schema: z.strictObject({
      dor_id: id("O id da dor."), intensidade: z.number().int().min(1).max(10).optional(), nota: z.string().max(500).optional(), passou: z.boolean().optional(),
    }),
    executar: async (ctx, { dor_id, passou, ...a }) => seOk(
      await editarDor(ctx.db, ctx.corredor.id, dor_id, { ...a, ...(passou === undefined ? {} : { resolvida: passou }) }, { hoje: ctx.hoje }),
      ({ novas, ...d }) => ({ dor: limpo(d), ...(novas.length ? { medalhas_novas: novas.map(medalha) } : {}) })),
  },
  cadastrar_tenis: {
    descricao: "Cadastra um tênis. `principal: true` quando é o que ela usa no dia a dia: os treinos sem tênis dito vão para ele.",
    schema: TENIS_NOVO,
    executar: async (ctx, a) => seOk(await criarTenis(ctx.db, ctx.corredor.id, a, { hoje: ctx.hoje }), (t) => ({ tenis: tenisParaModelo(t) })),
  },
  atualizar_tenis: {
    descricao: "Muda o limite, torna principal, aposenta ou reativa um tênis.",
    schema: z.strictObject({
      tenis_id: id("O id do tênis."), limite_km: z.number().positive().max(5000).optional(), principal: z.boolean().optional(), aposentado: z.boolean().optional(),
    }),
    executar: async (ctx, { tenis_id, ...a }) => seOk(await editarTenis(ctx.db, ctx.corredor.id, tenis_id, a, { hoje: ctx.hoje }), (t) => ({ tenis: tenisParaModelo(t) })),
  },
  salvar_perfil: {
    descricao: "Guarda o objetivo, a meta de treinos por semana ou algo que valha para sempre. null apaga.",
    schema: PERFIL,
    executar: async (ctx, a) => seOk(await salvarPerfil(ctx.db, ctx.corredor.id, a, { hoje: ctx.hoje }), (perfil) => ({ perfil })),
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
  if (!v.success) return falha("DADOS_INVALIDOS", { campos: [...new Set(v.error.issues.map((i) => i.path.join(".") || i.keys?.join(",") || i.code))].slice(0, 12) });
  try {
    const { erro, ...r } = await f.executar(ctx, v.data);
    return erro ? falha(erro, r) : { ok: true, resultado: r };
  } catch (err) {
    log.erro("PAPA_FERRAMENTA_ERRO", { ferramenta: nome, erro: err?.name, pg_codigo: /^[0-9A-Z]{5}$/.test(err?.code ?? "") ? err.code : undefined });
    return falha("ERRO_INTERNO");
  }
}

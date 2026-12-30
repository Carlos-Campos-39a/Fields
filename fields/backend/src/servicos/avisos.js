// Os avisos no WhatsApp (Fase 2): o ciclo que olha o relógio, e a fila do que tem de sair. Todo SQL de
// `avisos_envios` mora aqui; o de `entries` continua em entradas.js.
//
// Dois passos separados, de propósito:
//   1. MATERIALIZAR — a hora chegou: grava a linha na fila e, se repete, anda a data da entrada, tudo
//      num tx. A chave é entrada + instante, então o mesmo aviso só nasce uma vez, com o servidor
//      reiniciando no meio ou com dois no ar durante um deploy.
//   2. ENTREGAR — pega da fila com um aluguel (proxima_tentativa no futuro) e chama a Les Chats. Se o
//      processo morrer depois do POST e antes de anotar, a retentativa leva a mesma Idempotency-Key,
//      e a Les Chats devolve a mensagem original em vez de mandar outra.
//
// Janela de 24 h fechada e sem template: o aviso ESPERA, e sai assim que o Carlos escrever
// (liberarEsperando). Nada some calado: FALHOU aparece no contexto da próxima conversa.
//
// Logs: nenhum texto do Carlos — só ids, contagens e códigos.

import { tx } from "../db/pool.js";
import { log } from "../lib/log.js";
import { agoraLocal, hojeISO, somarDias } from "../lib/datas.js";
import { AVISAR_MIN_MAX, dataFutura, momentoDaEntrada, momentoDoAviso, paraVariavelDeTemplate, textoDoAviso, textoDoResumo } from "../dominio/avisos.js";
import {
  AVISO_DESCARTADO, AVISO_ENVIADO, AVISO_ESPERANDO, AVISO_FALHOU, AVISO_PENDENTE, REPETE_NUNCA,
} from "../dominio/enums.js";
import { avancarRepeticao, entradasComAviso, travarEntradaComAviso } from "./entradas.js";
import { resumoDoDia } from "./resumo.js";

export const CICLO_MS = 30_000;
/** Até quanto depois da hora ainda vale tocar. Mais que isso é notícia velha: fica só o registro. */
export const ATRASO_MAX_MS = 24 * 3_600_000;
/** A partir daqui o texto diz que atrasou. */
export const ATRASO_VISIVEL_MS = 10 * 60_000;
/** Quanto tempo depois da hora marcada o resumo da manhã ainda sai. */
export const RESUMO_TOLERANCIA_MIN = 180;
export const TENTATIVAS_MAX = 8;
/** PENDING na Les Chats por mais que isto (as tentativas dela somam uns 3 min) é fila perdida. */
export const PARADA_MS = 6 * 60_000;
const ALUGUEL_S = 120;
const LOTE = 10;

/** 1, 2, 4… minutos, até meia hora: as 8 tentativas cobrem pouco mais de uma hora e meia. */
export const esperaEntreTentativasS = (tentativas) => Math.min(60 * 2 ** (tentativas - 1), 1800);

const erroDe = (err) => ({ erro: err?.name ?? typeof err, pg_codigo: /^[0-9A-Z]{5}$/.test(err?.code ?? "") ? err.code : undefined });

async function inserir(db, { chave, entradaId = null, para, texto = null, status = AVISO_PENDENTE, motivo = null }) {
  const { rowCount } = await db.query(
    `INSERT INTO avisos_envios (chave, entrada_id, para, texto, status, motivo) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (chave) DO NOTHING`,
    [chave, entradaId, para, texto, status, motivo]
  );
  return rowCount > 0;
}

/** Passo 1 para os lembretes. Devolve quantos entraram na fila. */
export async function materializar(db, agora) {
  const hoje = hojeISO(agora);
  // A folga cobre a antecedência máxima para a frente e o atraso máximo para trás.
  const candidatas = await entradasComAviso(db, {
    de: somarDias(hoje, -2), ate: somarDias(hoje, AVISAR_MIN_MAX / 1440 + 1),
  });
  const venceu = (l) => { const m = momentoDoAviso(l); return m && m.getTime() <= agora.getTime() ? m : null; };
  const chaveDe = (l, momento) => `e:${l.id}:${Math.floor(momento.getTime() / 1000)}`;
  const vencidas = candidatas.filter(venceu);
  // O que não repete continua candidato por dois dias depois de tocar: sem este corte, seria um tx por
  // ciclo para cada um. (O que repete tem de passar: a data dele ainda precisa andar.)
  const { rows: ja } = await db.query("SELECT chave FROM avisos_envios WHERE chave = ANY($1)", [vencidas.map((l) => chaveDe(l, venceu(l)))]);
  const tocadas = new Set(ja.map((r) => r.chave));
  let novos = 0;
  for (const { id } of vencidas.filter((l) => l.repetir !== REPETE_NUNCA || !tocadas.has(chaveDe(l, venceu(l))))) {
    try {
      novos += await tx(db, async (c) => {
        // Relida com trava: entre a lista e aqui, o Carlos pode ter adiado ou excluído.
        const linha = await travarEntradaComAviso(c, id);
        const momento = linha && venceu(linha);
        if (!momento) return 0;
        // Contado da hora da ENTRADA: "um dia antes", registrado tarde, ainda é aviso de algo por vir.
        const atraso = agora.getTime() - momentoDaEntrada(linha).getTime();
        const velho = atraso > ATRASO_MAX_MS;
        const novo = await inserir(c, {
          chave: chaveDe(linha, momento), entradaId: id, para: momento,
          texto: textoDoAviso(linha, { atrasado: atraso > ATRASO_VISIVEL_MS }),
          ...(velho && { status: AVISO_DESCARTADO, motivo: "ATRASADO_DEMAIS" }),
        });
        const proxima = dataFutura(linha, agora);
        if (proxima) await avancarRepeticao(c, linha, proxima);
        return novo && !velho ? 1 : 0;
      });
    } catch (err) {
      // Uma entrada com problema não segura as outras; ela volta no próximo ciclo.
      log.erro("AVISO_ERRO", { etapa: "materializar", entrada_id: id, ...erroDe(err) });
    }
  }
  return novos;
}

/** Passo 1 para o resumo da manhã: uma linha por dia, também quando não há o que dizer. */
export async function materializarResumo(db, ctx, agora, horaDoResumo) {
  if (!horaDoResumo) return 0;
  const { data, hora } = agoraLocal(agora);
  const min = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  const passou = min(hora) - min(horaDoResumo);
  if (passou < 0 || passou > RESUMO_TOLERANCIA_MIN) return 0;
  const chave = `r:${data}`;
  const { rowCount } = await db.query("SELECT 1 FROM avisos_envios WHERE chave = $1", [chave]);
  if (rowCount) return 0;
  const texto = textoDoResumo((await resumoDoDia(db, ctx, data)).valor);
  const novo = await inserir(db, {
    chave, para: agora, texto, ...(!texto && { status: AVISO_DESCARTADO, motivo: "DIA_VAZIO" }),
  });
  return novo && texto ? 1 : 0;
}

/** Com quem se fala: a conversa mais recente do dono (só ele passa pela allowlist do webhook). */
async function destino(db) {
  const { rows } = await db.query(
    "SELECT conversation_id, bot_id FROM canais_whatsapp WHERE bot_id IS NOT NULL ORDER BY atualizado_em DESC LIMIT 1"
  );
  return rows[0] ? { conversationId: String(rows[0].conversation_id), botId: String(rows[0].bot_id) } : null;
}

const fechar = (db, chave, status, { motivo = null, mensagemId = null } = {}) => db.query(
  `UPDATE avisos_envios SET status = $2, motivo = $3, mensagem_id = COALESCE($4, mensagem_id), concluido_em = NOW() WHERE chave = $1`,
  [chave, status, motivo, mensagemId]
);

// A chave no POST leva o número do reenvio: uma mensagem que a Les Chats aceitou e reteve como
// rascunho precisa de chave nova, senão ela só devolveria o rascunho.
const chaveDoPost = (l) => `${l.chave}:${l.reenvios}`;

/** Passo 2. Cada linha é alugada por ALUGUEL_S antes do POST, que roda fora de qualquer tx. */
export async function entregar(db, enviador, { template }) {
  // Excluído depois de entrar na fila: não avisa.
  await db.query(
    `UPDATE avisos_envios a SET status = $1, motivo = 'ENTRADA_EXCLUIDA', concluido_em = NOW()
     WHERE a.status = ANY($2) AND a.entrada_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM entries e WHERE e.id = a.entrada_id AND e.deleted_at IS NULL)`,
    [AVISO_DESCARTADO, [AVISO_PENDENTE, AVISO_ESPERANDO]]
  );
  const { rows } = await db.query(
    `UPDATE avisos_envios SET tentativas = tentativas + 1, proxima_tentativa = NOW() + make_interval(secs => $2)
     WHERE chave IN (SELECT chave FROM avisos_envios WHERE status = $1 AND proxima_tentativa <= NOW()
                     ORDER BY para LIMIT $3 FOR UPDATE SKIP LOCKED)
     RETURNING chave, entrada_id, para, texto, tentativas, reenvios`,
    [AVISO_PENDENTE, ALUGUEL_S, LOTE]
  );
  if (rows.length === 0) return 0;
  const para = await destino(db);
  let enviados = 0;
  for (const l of rows.sort((a, b) => a.para - b.para)) {
    const r = para
      ? await enviador.enviar({
        ...para, chave: chaveDoPost(l), texto: l.texto,
        template: template && { name: template.nome, language: template.idioma, variables: [paraVariavelDeTemplate(l.texto)] },
      })
      : { tipo: "JANELA_FECHADA", semConversa: true };
    const base = { chave: l.chave, tentativa: l.tentativas, http: r.http, codigo: r.codigo, erro: r.erro };
    if (r.tipo === "ENVIADA") {
      await fechar(db, l.chave, AVISO_ENVIADO, { mensagemId: r.id });
      log.info("AVISO_ENVIADO", { ...base, mensagem_id: r.id });
      enviados++;
    } else if (r.tipo === "JANELA_FECHADA") {
      await db.query("UPDATE avisos_envios SET status = $2 WHERE chave = $1", [l.chave, AVISO_ESPERANDO]);
      log.warn("AVISO_ESPERANDO", { ...base, motivo: r.semConversa ? "SEM_CONVERSA" : "JANELA_FECHADA" });
    } else if (r.tipo === "TENTE_DE_NOVO" && l.tentativas < TENTATIVAS_MAX) {
      await db.query("UPDATE avisos_envios SET proxima_tentativa = NOW() + make_interval(secs => $2) WHERE chave = $1",
        [l.chave, esperaEntreTentativasS(l.tentativas)]);
      log.warn("AVISO_TENTAR_DE_NOVO", base);
    } else {
      await fechar(db, l.chave, AVISO_FALHOU, { motivo: r.codigo ?? (r.http ? `HTTP_${r.http}` : "SEM_RESPOSTA") });
      log.erro("AVISO_FALHOU", base);
    }
  }
  return enviados;
}

/**
 * O 201 da Les Chats é "aceitei", não "entreguei": a Meta pode recusar depois. Um minuto mais tarde se
 * confere, uma vez por ciclo até ter resposta ou passar uma hora.
 */
export async function conferir(db, enviador) {
  const { rows } = await db.query(
    `SELECT chave, mensagem_id, tentativas, concluido_em FROM avisos_envios
     WHERE status = $1 AND conferido_em IS NULL AND mensagem_id IS NOT NULL
       AND concluido_em BETWEEN NOW() - INTERVAL '1 hour' AND NOW() - INTERVAL '1 minute'
     ORDER BY concluido_em LIMIT $2`, [AVISO_ENVIADO, LOTE]
  );
  const para = rows.length ? await destino(db) : null;
  if (!para) return;
  for (const l of rows) {
    const r = await enviador.consultar({ mensagemId: l.mensagem_id, botId: para.botId });
    if (r.tipo !== "ENVIADA") continue;
    if (r.status === "PENDING") {
      // Aceita e parada: a fila de lá pode ter perdido o job. A MESMA chave de novo só a reenfileira.
      if (Date.now() - l.concluido_em.getTime() < PARADA_MS) continue;
      if (l.tentativas < TENTATIVAS_MAX) {
        await db.query("UPDATE avisos_envios SET status = $2, proxima_tentativa = NOW() WHERE chave = $1", [l.chave, AVISO_PENDENTE]);
        log.warn("AVISO_TENTAR_DE_NOVO", { chave: l.chave, codigo: "PARADA_NA_FILA" });
      } else {
        await fechar(db, l.chave, AVISO_FALHOU, { motivo: "PARADA_NA_FILA" });
        log.erro("AVISO_FALHOU", { chave: l.chave, codigo: "PARADA_NA_FILA" });
      }
      continue;
    }
    if (r.status === "FAILED") {
      await fechar(db, l.chave, AVISO_FALHOU, { motivo: "META_RECUSOU" });
      log.erro("AVISO_FALHOU", { chave: l.chave, codigo: "META_RECUSOU", mensagem_id: l.mensagem_id });
    } else if (r.status === "DRAFT") {
      await db.query("UPDATE avisos_envios SET status = $2, reenvios = reenvios + 1, tentativas = 0 WHERE chave = $1", [l.chave, AVISO_ESPERANDO]);
      log.warn("AVISO_ESPERANDO", { chave: l.chave, motivo: "VIROU_RASCUNHO" });
    } else {
      await db.query("UPDATE avisos_envios SET conferido_em = NOW() WHERE chave = $1", [l.chave]);
    }
  }
}

/**
 * O Carlos escreveu: a janela abriu, e o que esperava volta à fila. Chamado pelo webhook. O resumo de
 * outro dia não volta — "seu dia" de anteontem só confunde.
 */
export async function liberarEsperando(db, agora = new Date()) {
  await db.query("UPDATE avisos_envios SET status = $1, motivo = 'RESUMO_VELHO', concluido_em = NOW() WHERE status = $2 AND entrada_id IS NULL AND chave <> $3",
    [AVISO_DESCARTADO, AVISO_ESPERANDO, `r:${hojeISO(agora)}`]);
  const { rowCount } = await db.query(
    "UPDATE avisos_envios SET status = $1, proxima_tentativa = NOW(), tentativas = 0 WHERE status = $2", [AVISO_PENDENTE, AVISO_ESPERANDO]
  );
  if (rowCount) log.info("AVISOS_LIBERADOS", { avisos: rowCount });
  return rowCount;
}

/**
 * O que o Fields mandou (ou não conseguiu mandar) desde a última mensagem do Carlos no WhatsApp. O
 * aviso não passa pelo modelo; sem isto, "feito" ou "adia 10 min" chegariam a ele sem assunto.
 */
export async function avisosParaContexto(db, turnoId) {
  const { rows } = await db.query(
    `SELECT entrada_id, texto, status, concluido_em FROM avisos_envios
     WHERE status = ANY($1) AND concluido_em > GREATEST(NOW() - INTERVAL '48 hours',
       COALESCE((SELECT MAX(criado_em) FROM agente_turnos WHERE canal = 'whatsapp' AND id <> $2), '-infinity'))
     ORDER BY concluido_em DESC LIMIT 5`,
    [[AVISO_ENVIADO, AVISO_FALHOU], turnoId]
  );
  return rows.reverse().map((r) => ({
    entrada_id: r.entrada_id, texto: r.texto, entregue: r.status === AVISO_ENVIADO, quando: r.concluido_em,
  }));
}

/** Um ciclo inteiro. Nunca lança: cada etapa que falha loga, e as outras seguem. */
export async function ciclo(db, { enviador, template, horaDoResumo, comentariosMigrados, relogio = () => new Date() }) {
  const agora = relogio();
  const ctx = { origem: "sistema", turnoId: null, comentariosMigrados };
  for (const [etapa, fn] of [
    ["materializar", () => materializar(db, agora)],
    ["resumo", () => materializarResumo(db, ctx, agora, horaDoResumo)],
    ["entregar", () => entregar(db, enviador, { template })],
    ["conferir", () => conferir(db, enviador)],
  ]) {
    try { await fn(); } catch (err) { log.erro("AVISO_ERRO", { etapa, ...erroDe(err) }); }
  }
}

/** Liga o ciclo (server.js, depois do listen). Um ciclo lento não se sobrepõe ao seguinte. */
export function agendarAvisos(db, opcoes, { intervaloMs = CICLO_MS } = {}) {
  let rodando = false;
  const rodar = async () => {
    if (rodando) return;
    rodando = true;
    try { await ciclo(db, opcoes); } finally { rodando = false; }
  };
  rodar();
  const timer = setInterval(rodar, intervaloMs);
  timer.unref?.();
  return timer;
}

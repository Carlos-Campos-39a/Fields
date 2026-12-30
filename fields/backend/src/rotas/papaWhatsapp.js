import express from "express";
import { aw } from "../lib/rota.js";
import { log } from "../lib/log.js";
import { EVENTO_CONCLUIDO, EVENTO_EM_VOO } from "../dominio/enums.js";
import { lojaEventosSql } from "../servicos/whatsapp.js";
import {
  EVENTO_MENSAGEM, montarResposta, normalizarEnvelope, respostaHandoff, verificarAssinatura, verificarCabecalhos,
} from "../integracoes/leschats.js";
import { criarCliente } from "../agente/cliente.js";
import { TEXTO_FALHA, naFilaDoCorredor, rodarTurno } from "../papa/agente.js";
import { garantirCorredor, gravarMensagem, mensagensNasUltimas24h } from "../servicos/papa/corredores.js";

// O webhook do Papa-léguas: o mesmo contrato da Les Chats que rotas/whatsapp.js explica passo a passo
// (HMAC sobre o corpo cru, 200 para todo evento autenticado, idempotência pelo wamid, a rajada que só
// vem no `history`), no desenho do da Pat (rotas/patWhatsapp.js): segredo PRÓPRIO, quem pode chamar é
// decidido na Les Chats, e tudo — fila, histórico, limite — é por corredor.
//
// Um plano colado pode ter o tamanho de uma mensagem inteira do WhatsApp (4096): por isso ENTRADA_MAX é
// maior que o da Pat. Logs sem texto, telefone ou wamid.

export const CAMINHO_PAPA = "/papa/whatsapp";
const CORPO_MAX = "512kb";
const ENTRADA_MAX = 6000;
const JANELA_DA_RAJADA_MS = 10 * 60_000;
// O wamid entra em eventos_recebidos com prefixo: a tabela é a mesma do assistente do Fields.
const chaveDe = (eventId) => `papa:${eventId}`;

export const TEXTO_SEM_LEITURA = "Ainda não consigo abrir isso por aqui. Me conta por texto ou por áudio?";
export const TEXTO_AUDIO = "Não consegui entender esse áudio. Pode mandar por escrito?";
export const TEXTO_LIMITE = "Por hoje já conversamos bastante! Seus treinos estão guardados. Me chama amanhã que a gente segue.";

const SILENCIOSOS = new Set(["REACTION", "SYSTEM", "TEMPLATE"]);
const TIPO_NO_ESPELHO = { AUDIO: "AUDIO", IMAGE: "IMAGEM", VIDEO: "VIDEO", DOCUMENT: "DOCUMENTO" };

/** Uma mensagem do envelope → {tipo, texto} para o espelho, ou {fixo} quando não há o que ler. */
function lerMensagem(m) {
  const texto = m.tipo === "AUDIO" ? m.transcricao : m.tipo === "LOCATION" ? null : (m.texto ?? m.legenda);
  if (texto) return { tipo: TIPO_NO_ESPELHO[m.tipo] ?? "TEXTO", texto: texto.slice(0, ENTRADA_MAX) };
  return { fixo: m.tipo === "AUDIO" ? TEXTO_AUDIO : TEXTO_SEM_LEITURA };
}

const erroDe = (err) => ({ erro: err?.name ?? typeof err, pg_codigo: /^[0-9A-Z]{5}$/.test(err?.code ?? "") ? err.code : undefined });

/** `papa` são as costuras do teste: {cliente, relogio, esperaMaxMs, intervaloMs}. */
export function rotasPapaWhatsapp({ db, config, papa = {} }) {
  const r = express.Router();
  const cfg = config.papa;
  const eventos = lojaEventosSql(db);
  const relogio = papa.relogio ?? (() => new Date());
  const { esperaMaxMs = 25_000, intervaloMs = 500 } = papa;
  let cliente = papa.cliente ?? null;
  const oCliente = () => (cliente ??= criarCliente(cfg));

  const recusar = (res, v) => {
    log.warn("PAPA_ASSINATURA_RECUSADA", { motivo: v.motivo, desvio_s: v.desvio_s });
    res.locals.motivo = v.motivo;
    return res.status(403).json({ error: "assinatura_invalida" });
  };

  /** Antes de ler o corpo: a rota é pública. */
  function conferirCabecalhos(req, res, next) {
    req.origem = "whatsapp";
    if (!cfg.segredo) {
      res.locals.motivo = "PAPA_DESLIGADO";
      return res.status(503).json({ error: "papa_desligado" });
    }
    const json = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase() === "application/json";
    const v = json
      ? verificarCabecalhos(req.get("X-LesChats-Timestamp"), req.get("X-LesChats-Signature"), { agoraMs: relogio().getTime() })
      : { ok: false, motivo: "CONTENT_TYPE_NAO_JSON" };
    return v.ok ? next() : recusar(res, v);
  }

  /** Reentrega: o mesmo corpo. Com o turno em voo, espera; se não acabar a tempo, ticket. */
  async function repetir(e, reserva) {
    const limite = Date.now() + esperaMaxMs;
    let linha = reserva;
    while (linha?.status === EVENTO_EM_VOO && Date.now() + intervaloMs <= limite) {
      await new Promise((ok) => setTimeout(ok, intervaloMs));
      linha = await eventos.obter(chaveDe(e.eventId)).catch(() => null);
    }
    return linha?.status === EVENTO_CONCLUIDO
      ? linha.resposta ?? {}
      : respostaHandoff("BOT_FAILURE", "O Papa-léguas ainda processava esta mensagem e não respondeu a tempo.");
  }

  /** As mensagens que chegaram só no `history` (a rajada), ainda não atendidas. */
  async function rajada(e) {
    const referencia = Date.parse(e.criadoEm ?? e.enviadoEm ?? "") || relogio().getTime();
    const candidatas = e.anteriores.filter((m) =>
      m.externalId && !SILENCIOSOS.has(m.tipo) && !(referencia - Date.parse(m.criadoEm ?? "") > JANELA_DA_RAJADA_MS));
    if (!candidatas.length) return [];
    const novas = new Set(await eventos.absorver(candidatas.map((m) => chaveDe(m.externalId))));
    return candidatas.filter((m) => novas.delete(chaveDe(m.externalId))).map(lerMensagem).filter((m) => !m.fixo);
  }

  async function processar(e, prazoFinal) {
    if (!e.janelaAberta) return montarResposta({ janelaAberta: false }).corpo;
    if (SILENCIOSOS.has(e.tipo) && e.anteriores.length === 0) return {};

    const corredor = await garantirCorredor(db, { waId: e.waId, nome: e.nome, conversationId: e.conversationId });
    return naFilaDoCorredor(corredor.id, async () => {
      const daVez = SILENCIOSOS.has(e.tipo) ? null : lerMensagem(e);
      const mensagens = [...await rajada(e), ...(daVez && !daVez.fixo ? [daVez] : [])];
      const responder = async (texto) => {
        const { corpo } = montarResposta({ janelaAberta: true, texto });
        await gravarMensagem(db, corredor.id, "PAPA", { texto: corpo.text });
        return corpo;
      };
      if (mensagens.length === 0) return daVez?.fixo ? responder(daVez.fixo) : {};

      const jaHoje = await mensagensNasUltimas24h(db, corredor.id);
      for (const m of mensagens) await gravarMensagem(db, corredor.id, "CORREDOR", m);
      if (jaHoje >= cfg.limiteDiario) {
        log.warn("PAPA_LIMITE_DIARIO", { corredor_id: corredor.id, limite: cfg.limiteDiario });
        return responder(TEXTO_LIMITE);
      }
      const turno = await rodarTurno({ db, config, cliente: oCliente(), corredor, relogio, prazoFinal });
      return responder(turno.texto);
    });
  }

  r.post(CAMINHO_PAPA, conferirCabecalhos, express.raw({ type: "application/json", limit: CORPO_MAX }), aw(async (req, res) => {
    const inicio = Date.now();
    const prazoFinal = relogio().getTime() + cfg.orcamentoMs; // conta a espera na fila: o POST tem 120 s
    const corpoCru = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const v = verificarAssinatura(corpoCru, req.get("X-LesChats-Timestamp"), req.get("X-LesChats-Signature"), cfg.segredo, {
      agoraMs: relogio().getTime(),
    });
    if (!v.ok) return recusar(res, v);

    let bruto;
    try { bruto = JSON.parse(corpoCru.toString("utf8")); } catch { bruto = null; }
    if (bruto && typeof bruto === "object" && bruto.event !== EVENTO_MENSAGEM) return res.status(204).end();
    if (!cfg.habilitado) {
      res.locals.motivo = "PAPA_DESLIGADO";
      return res.json(respostaHandoff("NO_BOT", "O Papa-léguas está desligado."));
    }
    const n = normalizarEnvelope(bruto);
    if (!n.ok) {
      log.warn("PAPA_ENVELOPE_INVALIDO", { campos: n.campos });
      return res.json(respostaHandoff("BOT_FAILURE", "O Papa-léguas não conseguiu ler o envelope desta mensagem."));
    }
    const e = n.envelope;

    let corpo;
    try {
      const reserva = await eventos.reservar(chaveDe(e.eventId));
      if (!reserva.nova) {
        res.locals.motivo = "REPETIDO";
        return res.json(await repetir(e, reserva));
      }
      corpo = await processar(e, prazoFinal);
    } catch (err) {
      // Nunca 5xx: a Les Chats retentaria e, na terceira falha, tiraria o bot da conversa.
      log.erro("PAPA_ERRO_INTERNO", { ...erroDe(err), pilha: String(err?.stack ?? "").split("\n").slice(1, 5).map((l) => l.trim()) });
      res.locals.motivo = "ERRO_INTERNO";
      corpo = montarResposta({ janelaAberta: true, texto: TEXTO_FALHA }).corpo;
    }
    await eventos.concluir(chaveDe(e.eventId), { resposta: corpo })
      .catch((err) => log.erro("PAPA_DEDUP_FALHOU", erroDe(err)));
    log.info("PAPA_RESPOSTA", { tipo: e.tipo, attempt: e.attempt, conversation_id: e.conversationId ?? undefined, duration_ms: Date.now() - inicio });
    return res.json(corpo);
  }));

  return r;
}

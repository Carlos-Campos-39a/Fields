import express from "express";
import { aw } from "../lib/rota.js";
import { log } from "../lib/log.js";
import { EVENTO_CONCLUIDO, EVENTO_EM_VOO } from "../dominio/enums.js";
import { lojaEventosSql } from "../servicos/whatsapp.js";
import {
  EVENTO_MENSAGEM, montarResposta, normalizarEnvelope, respostaHandoff, verificarAssinatura, verificarCabecalhos,
} from "../integracoes/leschats.js";
import { criarCliente } from "../agente/cliente.js";
import { TEXTO_FALHA, naFilaDoContato, rodarTurnoDaPat } from "../pat/agente.js";
import { lerLocalizacao } from "../pat/localizacao.js";
import { garantirContato, gravarMensagem, gravarPosicao, mensagensNasUltimas24h } from "../servicos/pat/contatos.js";

// O webhook da Pat: o mesmo contrato da Les Chats que rotas/whatsapp.js explica passo a passo (HMAC
// sobre o corpo cru, 200 para todo evento autenticado, idempotência pelo wamid, a rajada que só vem no
// `history`). O que muda:
//   - quem pode falar com ela é decidido na Les Chats (`allowed_wa_ids`, com "Oi Pat"): aqui não há
//     allowlist, e sim um limite por pessoa — ela atende o público, e cada mensagem custa;
//   - tudo é por contato: fila, histórico, preferências, posição;
//   - a conversa inteira é gravada (pat_mensagens), porque a tela a mostra.
//
// Pública como a outra (ROTAS_PUBLICAS), com segredo PRÓPRIO: o de um bot não abre o outro.
// Logs sem texto, telefone, coordenada ou wamid.

export const CAMINHO_PAT = "/pat/whatsapp";
const CORPO_MAX = "512kb";
const ENTRADA_MAX = 2000;
const JANELA_DA_RAJADA_MS = 10 * 60_000;
// O wamid entra em eventos_recebidos com prefixo: a tabela é a mesma do assistente do Fields.
const chaveDe = (eventId) => `pat:${eventId}`;

export const TEXTO_SEM_LEITURA = "Ainda não consigo abrir isso por aqui. Me conta por escrito o que você procura, ou manda sua localização?";
export const TEXTO_AUDIO = "Não consegui entender esse áudio. Pode mandar por escrito?";
export const TEXTO_LIMITE = "Por hoje já conversamos bastante! Volta amanhã que eu sigo te ajudando a achar um lugar bom.";

const SILENCIOSOS = new Set(["REACTION", "SYSTEM", "TEMPLATE"]);
const TIPO_NO_ESPELHO = { AUDIO: "AUDIO", LOCATION: "LOCALIZACAO", IMAGE: "IMAGEM", VIDEO: "VIDEO", DOCUMENT: "DOCUMENTO" };

/** Uma mensagem do envelope → {tipo, texto, posicao} para o espelho, ou {fixo} quando não há o que ler. */
function lerMensagem(m) {
  if (m.tipo === "LOCATION") {
    const p = lerLocalizacao(m.texto);
    if (!p) return { fixo: TEXTO_SEM_LEITURA };
    // As coordenadas ficam só no contato; no espelho (e no modelo) vai o fato, sem o endereço exato.
    return { tipo: "LOCALIZACAO", texto: "[compartilhou a localização atual]", posicao: p };
  }
  const texto = m.tipo === "AUDIO" ? m.transcricao : (m.texto ?? m.legenda);
  if (texto) return { tipo: TIPO_NO_ESPELHO[m.tipo] ?? "TEXTO", texto: texto.slice(0, ENTRADA_MAX) };
  return { fixo: m.tipo === "AUDIO" ? TEXTO_AUDIO : TEXTO_SEM_LEITURA };
}

const erroDe = (err) => ({ erro: err?.name ?? typeof err, pg_codigo: /^[0-9A-Z]{5}$/.test(err?.code ?? "") ? err.code : undefined });

/** `pat` são as costuras do teste: {cliente, relogio, esperaMaxMs, intervaloMs}. */
export function rotasPatWhatsapp({ db, config, pat = {} }) {
  const r = express.Router();
  const cfg = config.pat;
  const eventos = lojaEventosSql(db);
  const relogio = pat.relogio ?? (() => new Date());
  const { esperaMaxMs = 25_000, intervaloMs = 500 } = pat;
  let cliente = pat.cliente ?? null;
  const oCliente = () => (cliente ??= criarCliente(cfg));

  const recusar = (res, v) => {
    log.warn("PAT_ASSINATURA_RECUSADA", { motivo: v.motivo, desvio_s: v.desvio_s });
    res.locals.motivo = v.motivo;
    return res.status(403).json({ error: "assinatura_invalida" });
  };

  /** Antes de ler o corpo: a rota é pública. */
  function conferirCabecalhos(req, res, next) {
    req.origem = "whatsapp";
    if (!cfg.segredo) {
      res.locals.motivo = "PAT_DESLIGADA";
      return res.status(503).json({ error: "pat_desligada" });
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
      : respostaHandoff("BOT_FAILURE", "A Pat ainda processava esta mensagem e não respondeu a tempo.");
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

    let contato = await garantirContato(db, { waId: e.waId, nome: e.nome });
    return naFilaDoContato(contato.id, async () => {
      const daVez = SILENCIOSOS.has(e.tipo) ? null : lerMensagem(e);
      const mensagens = [...await rajada(e), ...(daVez && !daVez.fixo ? [daVez] : [])];
      const responder = async (texto) => {
        const { corpo } = montarResposta({ janelaAberta: true, texto });
        await gravarMensagem(db, contato.id, "PAT", { texto: corpo.text });
        return corpo;
      };
      if (mensagens.length === 0) return daVez?.fixo ? responder(daVez.fixo) : {};

      const jaHoje = await mensagensNasUltimas24h(db, contato.id);
      for (const m of mensagens) {
        await gravarMensagem(db, contato.id, "USUARIO", m);
        if (m.posicao) await gravarPosicao(db, contato.id, m.posicao);
      }
      if (jaHoje >= cfg.limiteDiario) {
        log.warn("PAT_LIMITE_DIARIO", { contato_id: contato.id, limite: cfg.limiteDiario });
        return responder(TEXTO_LIMITE);
      }
      contato = await garantirContato(db, { waId: e.waId, nome: e.nome }); // com a posição de agora
      const turno = await rodarTurnoDaPat({ db, config, cliente: oCliente(), contato, relogio, prazoFinal });
      return responder(turno.texto);
    });
  }

  r.post(CAMINHO_PAT, conferirCabecalhos, express.raw({ type: "application/json", limit: CORPO_MAX }), aw(async (req, res) => {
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
      res.locals.motivo = "PAT_DESLIGADA";
      return res.json(respostaHandoff("NO_BOT", "A Pat está desligada."));
    }
    const n = normalizarEnvelope(bruto);
    if (!n.ok) {
      log.warn("PAT_ENVELOPE_INVALIDO", { campos: n.campos });
      return res.json(respostaHandoff("BOT_FAILURE", "A Pat não conseguiu ler o envelope desta mensagem."));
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
      log.erro("PAT_ERRO_INTERNO", { ...erroDe(err), pilha: String(err?.stack ?? "").split("\n").slice(1, 5).map((l) => l.trim()) });
      res.locals.motivo = "ERRO_INTERNO";
      corpo = montarResposta({ janelaAberta: true, texto: TEXTO_FALHA }).corpo;
    }
    await eventos.concluir(chaveDe(e.eventId), { resposta: corpo })
      .catch((err) => log.erro("PAT_DEDUP_FALHOU", erroDe(err)));
    log.info("PAT_RESPOSTA", { tipo: e.tipo, attempt: e.attempt, conversation_id: e.conversationId ?? undefined, duration_ms: Date.now() - inicio });
    return res.json(corpo);
  }));

  return r;
}

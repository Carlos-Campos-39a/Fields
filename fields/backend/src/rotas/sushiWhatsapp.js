import express from "express";
import { aw } from "../lib/rota.js";
import { log } from "../lib/log.js";
import { EVENTO_CONCLUIDO, EVENTO_EM_VOO } from "../dominio/enums.js";
import { lojaEventosSql } from "../servicos/whatsapp.js";
import {
  EVENTO_MENSAGEM, montarResposta, normalizarEnvelope, respostaHandoff, verificarAssinatura, verificarCabecalhos,
} from "../integracoes/leschats.js";
import { ARQUIVOS_MAX, legivel, prepararArquivo } from "../integracoes/midia.js";
import { criarCliente } from "../agente/cliente.js";
import { TEXTO_FALHA, naFilaDoAluno, rodarTurno } from "../sushi/agente.js";
import { pngDoCartao } from "../sushi/cartao.js";
import { garantirAluno, gravarMensagem, lerCartao, mensagensNasUltimas24h } from "../servicos/sushi/alunos.js";
import { liberar, linkDoCartao } from "../servicos/sushi/envios.js";

// O webhook do Sushi-sensei: o mesmo contrato da Les Chats que rotas/whatsapp.js explica passo a passo
// (HMAC sobre o corpo cru, 200 para todo evento autenticado, idempotência pelo wamid, a rajada que só
// vem no `history`), no desenho do Papa-léguas (rotas/papaWhatsapp.js): segredo PRÓPRIO, quem pode
// chamar é decidido na Les Chats, e tudo — fila, histórico, limite — é por aluno.
//
// Duas diferenças do Papa-léguas: a imagem que o aluno manda vai ao modelo (integracoes/midia.js), e a
// resposta pode levar um flash card, servido como PNG por GET /sushi/cartao/:token.png. Essa rota é
// pública porque quem busca o arquivo é a Meta; o token é aleatório e o cartão não tem dado pessoal.
// Logs sem texto, telefone ou wamid.

export const CAMINHO_SUSHI = "/sushi/whatsapp";
const CORPO_MAX = "512kb";
const ENTRADA_MAX = 4000;
const JANELA_DA_RAJADA_MS = 10 * 60_000;
// O wamid entra em eventos_recebidos com prefixo: a tabela é a mesma do assistente do Fields.
const chaveDe = (eventId) => `sushi:${eventId}`;

export const TEXTO_SEM_LEITURA = "Isso eu ainda não consigo abrir por aqui. Me manda por texto, áudio ou foto?";
export const TEXTO_AUDIO = "Não consegui entender esse áudio. Pode mandar por escrito?";
export const TEXTO_LIMITE = "Por hoje já estudamos bastante! Descansa a cabeça, que amanhã tem lição nova. またあした!";
export const SEM_LEGENDA = "(imagem sem legenda)";
export const IMAGEM_NAO_ABRIU = "[a imagem não pôde ser aberta]";

const SILENCIOSOS = new Set(["REACTION", "SYSTEM", "TEMPLATE"]);
const TIPO_NO_ESPELHO = { AUDIO: "AUDIO", IMAGE: "IMAGEM", VIDEO: "VIDEO", DOCUMENT: "DOCUMENTO" };
const TOKEN = /^[0-9a-f]{32}$/;
/** Os últimos PNGs desenhados: a Meta busca o mesmo link mais de uma vez, e o painel também. */
const CACHE_MAX = 40;

/** Uma mensagem do envelope → {tipo, texto, midia?} para o espelho, ou {fixo} quando não há o que ler. */
function lerMensagem(m) {
  if (legivel(m.midia)) {
    return { tipo: TIPO_NO_ESPELHO[m.tipo] ?? "IMAGEM", texto: (m.legenda ?? m.texto ?? SEM_LEGENDA).slice(0, ENTRADA_MAX), midia: m.midia };
  }
  const texto = m.tipo === "AUDIO" ? m.transcricao : m.tipo === "LOCATION" ? null : (m.texto ?? m.legenda);
  if (texto) return { tipo: TIPO_NO_ESPELHO[m.tipo] ?? "TEXTO", texto: texto.slice(0, ENTRADA_MAX) };
  return { fixo: m.tipo === "AUDIO" ? TEXTO_AUDIO : TEXTO_SEM_LEITURA };
}

const erroDe = (err) => ({ erro: err?.name ?? typeof err, pg_codigo: /^[0-9A-Z]{5}$/.test(err?.code ?? "") ? err.code : undefined });

/** `sushi` são as costuras do teste: {cliente, relogio, fetch, esperaMaxMs, intervaloMs}. */
export function rotasSushiWhatsapp({ db, config, sushi = {} }) {
  const r = express.Router();
  const cfg = config.sushi;
  const eventos = lojaEventosSql(db);
  const relogio = sushi.relogio ?? (() => new Date());
  const { esperaMaxMs = 25_000, intervaloMs = 500 } = sushi;
  let cliente = sushi.cliente ?? null;
  const oCliente = () => (cliente ??= criarCliente(cfg));
  const pngs = new Map();

  const recusar = (res, v) => {
    log.warn("SUSHI_ASSINATURA_RECUSADA", { motivo: v.motivo, desvio_s: v.desvio_s });
    res.locals.motivo = v.motivo;
    return res.status(403).json({ error: "assinatura_invalida" });
  };

  /** Antes de ler o corpo: a rota é pública. */
  function conferirCabecalhos(req, res, next) {
    req.origem = "whatsapp";
    if (!cfg.segredo) {
      res.locals.motivo = "SUSHI_DESLIGADO";
      return res.status(503).json({ error: "sushi_desligado" });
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
      : respostaHandoff("BOT_FAILURE", "O Sushi-sensei ainda processava esta mensagem e não respondeu a tempo.");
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

  /** Sobe as imagens do turno para o modelo. A que falha segue só com a legenda, e o modelo sabe que não a viu. */
  async function anexarArquivos(mensagens) {
    const alvos = mensagens.filter((m) => m.midia).slice(-ARQUIVOS_MAX);
    const enviar = oCliente().enviarArquivo?.bind(oCliente());
    await Promise.all(alvos.map(async (m) => {
      const arquivo = await prepararArquivo(m.midia, { enviar, fetch: sushi.fetch });
      if (arquivo) m.arquivo = arquivo;
    }));
    for (const m of mensagens) if (m.midia && !m.arquivo) m.texto = `${m.texto} ${IMAGEM_NAO_ABRIU}`;
  }

  async function processar(e, prazoFinal) {
    if (!e.janelaAberta) return montarResposta({ janelaAberta: false }).corpo;
    if (SILENCIOSOS.has(e.tipo) && e.anteriores.length === 0) return {};

    const aluno = await garantirAluno(db, { waId: e.waId, nome: e.nome, conversationId: e.conversationId, botId: e.botId });
    // Ele escreveu: a janela de 24 h abriu, e a lição que esperava sai no próximo ciclo.
    await liberar(db, aluno.id).catch((err) => log.erro("SUSHI_ERRO", { etapa: "liberar", ...erroDe(err) }));
    return naFilaDoAluno(aluno.id, async () => {
      const daVez = SILENCIOSOS.has(e.tipo) ? null : lerMensagem(e);
      const mensagens = [...await rajada(e), ...(daVez && !daVez.fixo ? [daVez] : [])];
      const responder = async (texto, cartao = null) => {
        const imagem = cartao && cfg.urlPublica ? { url: linkDoCartao(cfg.urlPublica, cartao.token), legenda: cartao.legenda } : null;
        const { corpo } = montarResposta({ janelaAberta: true, texto, imagem });
        await gravarMensagem(db, aluno.id, "SENSEI", { texto: imagem ? `${corpo.text}\n[flash card enviado: ${cartao.legenda}]` : corpo.text });
        return corpo;
      };
      if (mensagens.length === 0) return daVez?.fixo ? responder(daVez.fixo) : {};

      const jaHoje = await mensagensNasUltimas24h(db, aluno.id);
      if (jaHoje < cfg.limiteDiario) await anexarArquivos(mensagens);
      for (const m of mensagens) await gravarMensagem(db, aluno.id, "ALUNO", m);
      if (jaHoje >= cfg.limiteDiario) {
        log.warn("SUSHI_LIMITE_DIARIO", { aluno_id: aluno.id, limite: cfg.limiteDiario });
        return responder(TEXTO_LIMITE);
      }
      const turno = await rodarTurno({ db, config, cliente: oCliente(), aluno, relogio, prazoFinal });
      return responder(turno.texto, turno.cartao);
    });
  }

  r.post(CAMINHO_SUSHI, conferirCabecalhos, express.raw({ type: "application/json", limit: CORPO_MAX }), aw(async (req, res) => {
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
      res.locals.motivo = "SUSHI_DESLIGADO";
      return res.json(respostaHandoff("NO_BOT", "O Sushi-sensei está desligado."));
    }
    const n = normalizarEnvelope(bruto);
    if (!n.ok) {
      log.warn("SUSHI_ENVELOPE_INVALIDO", { campos: n.campos });
      return res.json(respostaHandoff("BOT_FAILURE", "O Sushi-sensei não conseguiu ler o envelope desta mensagem."));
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
      log.erro("SUSHI_ERRO_INTERNO", { ...erroDe(err), pilha: String(err?.stack ?? "").split("\n").slice(1, 5).map((l) => l.trim()) });
      res.locals.motivo = "ERRO_INTERNO";
      corpo = montarResposta({ janelaAberta: true, texto: TEXTO_FALHA }).corpo;
    }
    await eventos.concluir(chaveDe(e.eventId), { resposta: corpo })
      .catch((err) => log.erro("SUSHI_DEDUP_FALHOU", erroDe(err)));
    log.info("SUSHI_RESPOSTA", {
      tipo: e.tipo, attempt: e.attempt, imagem: Boolean(corpo?.image), conversation_id: e.conversationId ?? undefined, duration_ms: Date.now() - inicio,
    });
    return res.json(corpo);
  }));

  // O PNG do flash card. O dado do cartão não muda depois de criado, então o link pode ficar em cache.
  r.get("/sushi/cartao/:token.png", aw(async (req, res) => {
    req.origem = "publico";
    const { token } = req.params;
    if (!TOKEN.test(token)) return res.status(404).json({ error: "nao_encontrado" });
    let png = pngs.get(token);
    if (!png) {
      const dado = await lerCartao(db, token);
      if (!dado) return res.status(404).json({ error: "nao_encontrado" });
      png = pngDoCartao(dado);
      pngs.set(token, png);
      if (pngs.size > CACHE_MAX) pngs.delete(pngs.keys().next().value);
    }
    res.set({ "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" });
    return res.send(png);
  }));

  return r;
}

// O sentido Fields → Les Chats (contrato, Fase 2): mandar uma mensagem que o Carlos não pediu agora.
// Assina com o MESMO segredo da entrada, e a resposta volta em categorias que servicos/avisos.js trata.
//
// O envio leva o texto e, se houver, o template: quem escolhe é a Les Chats, que conhece a janela de
// 24 h no instante do envio. Perguntar antes abriria uma corrida entre a pergunta e a mensagem.

import { assinar } from "./leschats.js";

export const TIMEOUT_ENVIO_MS = 15_000;

/** Desfechos: ENVIADA (id), JANELA_FECHADA (nada foi gravado lá), TENTE_DE_NOVO e RECUSADA (definitiva). */
export function classificar(status, corpo) {
  if ((status === 200 || status === 201) && corpo?.id != null) {
    return { tipo: "ENVIADA", id: String(corpo.id), status: String(corpo.status ?? "") };
  }
  const codigo = typeof corpo?.detail?.code === "string" ? corpo.detail.code : undefined;
  if (status === 409 && codigo === "WINDOW_CLOSED") return { tipo: "JANELA_FECHADA" };
  if (status === 408 || status === 429 || status >= 500) return { tipo: "TENTE_DE_NOVO", http: status };
  // 2xx sem id não é entrega nem recusa: algo no caminho respondeu no lugar da Les Chats.
  if (status < 400) return { tipo: "TENTE_DE_NOVO", http: status };
  return { tipo: "RECUSADA", http: status, codigo };
}

export function criarEnviador({ apiUrl, segredo, fetch = globalThis.fetch, agoraMs = Date.now }) {
  async function pedir(metodo, caminho, { botId, corpo, chave }) {
    const ts = String(Math.floor(agoraMs() / 1000));
    let resp;
    try {
      resp = await fetch(new URL(caminho, apiUrl), {
        method: metodo,
        redirect: "error", // um redirect reenviaria o corpo assinado para outro host
        signal: AbortSignal.timeout(TIMEOUT_ENVIO_MS),
        headers: {
          ...(corpo && { "Content-Type": "application/json" }),
          ...(chave && { "Idempotency-Key": chave }),
          "X-LesChats-Bot-Id": String(botId),
          "X-LesChats-Timestamp": ts,
          // Sem corpo (GET), o que se assina é o caminho.
          "X-LesChats-Signature": assinar(corpo ?? caminho, ts, segredo),
        },
        body: corpo,
      });
    } catch (err) {
      return { tipo: "TENTE_DE_NOVO", erro: err?.name ?? typeof err };
    }
    return classificar(resp.status, await resp.json().catch(() => null));
  }

  return {
    // Texto OU imagem, nunca os dois: a legenda vai em `imagem.legenda` (contrato, 2026-12-31).
    enviar: ({ conversationId, botId, chave, texto, template, imagem }) =>
      pedir("POST", `/integrations/v1/conversations/${encodeURIComponent(conversationId)}/messages`, {
        botId, chave,
        corpo: JSON.stringify(imagem
          ? { image: { url: imagem.url, ...(imagem.legenda && { caption: imagem.legenda }) } }
          : { text: texto, ...(template && { template }) }),
      }),
    consultar: ({ mensagemId, botId }) =>
      pedir("GET", `/integrations/v1/messages/${encodeURIComponent(mensagemId)}`, { botId }),
  };
}

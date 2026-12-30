// O arquivo de uma mensagem do WhatsApp: baixar da Les Chats (o `media_url` do envelope, um link
// assinado que expira) e entregar ao modelo pela Files API.
//
// Por que a Files API, e não os bytes na mensagem: o histórico da sessão é gravado e reenviado byte a
// byte (sessoes.js). Um base64 iria inteiro em toda chamada seguinte, e um link expiraria com a sessão
// viva. O `file_id` é curto e não muda. O arquivo se apaga sozinho (VALIDADE_S): bem mais que uma
// sessão dura, então não sobra nada para limpar.
//
// Nunca lança: sem o arquivo, o turno segue com a legenda, e o modelo sabe que não o viu.
// Logs: só códigos, tipo e tamanho. Nem a URL (a assinatura dá acesso ao arquivo), nem o nome.

import { log } from "../lib/log.js";

const MB = 1024 * 1024;
export const VALIDADE_S = 30 * 24 * 3600;
/** Baixar e enviar, juntos. Sai do orçamento do turno. */
export const PRAZO_MIDIA_MS = 25_000;
/** Um álbum tem até uns 10 itens; mais que isto por turno é custo sem ganho. */
export const ARQUIVOS_MAX = 5;

// Pelo MIME, não pelo tipo da mensagem: foto mandada "como documento" também é imagem.
const TIPOS = Object.freeze({
  "image/jpeg": { bloco: "image", max: 10 * MB, ext: "jpg" },
  "image/png": { bloco: "image", max: 10 * MB, ext: "png" },
  "image/webp": { bloco: "image", max: 10 * MB, ext: "webp" },
  "application/pdf": { bloco: "document", max: 25 * MB, ext: "pdf" },
  "text/plain": { bloco: "document", max: 1 * MB, ext: "txt" },
});

const mimeDe = (v) => String(v ?? "").split(";")[0].trim().toLowerCase();

export const legivel = (midia) => Boolean(midia?.url && Object.hasOwn(TIPOS, mimeDe(midia.mime)));

/** Só https, para um nome público: o envelope é assinado, mas o servidor não busca endereço interno por ele. */
export function urlPermitida(valor) {
  let u;
  try { u = new URL(valor); } catch { return false; }
  const h = u.hostname.toLowerCase();
  return u.protocol === "https:" && !u.username && !u.port && h.includes(".") && !h.startsWith("[") &&
    !/^[\d.]+$/.test(h) && !/\.(internal|local|localhost)$/.test(h);
}

class ErroMidia extends Error {
  constructor(codigo) { super(codigo); this.codigo = codigo; }
}

async function baixar(url, { max, fetch, signal }) {
  const resp = await fetch(url, { signal, redirect: "error" });
  if (!resp.ok) throw new ErroMidia(`HTTP_${resp.status}`);
  if (Number(resp.headers.get("content-length") ?? 0) > max) throw new ErroMidia("GRANDE_DEMAIS");
  // O tamanho anunciado pode faltar ou mentir: conta o que chega.
  const partes = [];
  let total = 0;
  for await (const parte of resp.body ?? []) {
    total += parte.length;
    if (total > max) throw new ErroMidia("GRANDE_DEMAIS");
    partes.push(parte);
  }
  if (total === 0) throw new ErroMidia("VAZIO");
  return Buffer.concat(partes);
}

/** {url, mime} → {id, bloco} para o motor, ou null. `enviar` é o cliente.enviarArquivo do modelo. */
export async function prepararArquivo(midia, { enviar, fetch = globalThis.fetch, prazoMs = PRAZO_MIDIA_MS }) {
  const mime = mimeDe(midia?.mime);
  if (!legivel(midia) || typeof enviar !== "function") return null;
  const tipo = TIPOS[mime];
  const inicio = Date.now();
  let bytes;
  try {
    if (!urlPermitida(midia.url)) throw new ErroMidia("URL_RECUSADA");
    const signal = AbortSignal.timeout(prazoMs);
    const conteudo = await baixar(midia.url, { max: tipo.max, fetch, signal });
    bytes = conteudo.length;
    const id = await enviar({ conteudo, mime, nome: `anexo.${tipo.ext}`, validadeS: VALIDADE_S, signal });
    log.info("MIDIA_PRONTA", { mime, bytes, duration_ms: Date.now() - inicio });
    return { id, bloco: tipo.bloco };
  } catch (err) {
    log.warn("MIDIA_FALHOU", {
      mime, bytes, motivo: err?.codigo ?? err?.name ?? typeof err, status: err?.status, duration_ms: Date.now() - inicio,
    });
    return null;
  }
}

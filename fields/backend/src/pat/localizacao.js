// Coordenadas: do que a pessoa manda no WhatsApp e do link do Google Maps que o operador cola.

import { log } from "../lib/log.js";

const N = "(-?\\d{1,3}(?:\\.\\d+)?)";
const PAR = new RegExp(`^\\s*${N}\\s*,\\s*${N}\\s*$`);

function par(lat, lng) {
  const [a, b] = [Number(lat), Number(lng)];
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return { lat: a, lng: b };
}

/** O texto de uma mensagem LOCATION da Les Chats: "rótulo (lat,lng)" ou "lat,lng". */
export function lerLocalizacao(texto) {
  const t = String(texto ?? "").trim();
  const comRotulo = new RegExp(`^([\\s\\S]*)\\(\\s*${N}\\s*,\\s*${N}\\s*\\)$`).exec(t);
  if (comRotulo) {
    const p = par(comRotulo[2], comRotulo[3]);
    return p && { ...p, rotulo: comRotulo[1].trim().slice(0, 120) || null };
  }
  const m = PAR.exec(t);
  const p = m && par(m[1], m[2]);
  return p ? { ...p, rotulo: null } : null;
}

/**
 * As coordenadas escritas numa URL do Maps, ou null. A ordem importa: `!3d…!4d…` é o PINO do lugar;
 * `@lat,lng` é só o centro da tela, que pode estar quarteirões adiante — é o último recurso.
 */
export function coordenadasDaUrl(url) {
  let texto = String(url ?? "");
  try { texto = decodeURIComponent(texto); } catch { /* % solto: segue com a URL crua */ }
  const pino = [...texto.matchAll(new RegExp(`!3d${N}!4d${N}`, "g"))].at(-1);
  if (pino) return par(pino[1], pino[2]);
  const consulta = new RegExp(`[?&](?:q|query|ll|destination|daddr)=(?:loc:)?${N},\\+?\\s*${N}(?=[&#\\s]|$)`).exec(texto);
  if (consulta) return par(consulta[1], consulta[2]);
  const centro = new RegExp(`@${N},${N}(?:,|$)`).exec(texto);
  return centro ? par(centro[1], centro[2]) : null;
}

const HOST_DO_MAPS = /^(?:maps\.app\.goo\.gl|goo\.gl|(?:[a-z0-9-]+\.)*google\.(?:com|com\.br))$/i;
const SALTOS_MAX = 5;

/** O servidor só segue link do Google, por https e na porta padrão: a URL vem de fora (SSRF). */
export function linkDoMaps(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" || u.port || u.username || u.password || !HOST_DO_MAPS.test(u.hostname)) return null;
  return u;
}

/**
 * Link do Maps → {lat,lng} ou null. Link curto (o do botão Compartilhar) só tem as coordenadas na URL
 * para onde redireciona: cada salto é conferido de novo contra a lista de hosts, e o corpo nunca é lido.
 */
export async function resolverLinkDoMaps(url, { buscar = fetch, timeoutMs = 5000 } = {}) {
  let atual = linkDoMaps(url);
  if (!atual) return null;
  const sinal = AbortSignal.timeout(timeoutMs);
  for (let i = 0; i <= SALTOS_MAX; i++) {
    const achado = coordenadasDaUrl(atual.href);
    if (achado) return achado;
    let destino;
    try {
      const r = await buscar(atual.href, { redirect: "manual", signal: sinal });
      await r.body?.cancel?.();
      destino = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
    } catch (err) {
      log.warn("PAT_MAPS_NAO_RESOLVIDO", { erro: err?.name, salto: i });
      return null;
    }
    if (!destino) return null;
    try { atual = linkDoMaps(new URL(destino, atual).href); } catch { return null; }
    if (!atual) return null;
  }
  return null;
}

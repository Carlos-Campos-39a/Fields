// O ranking da Pat: puro, sem banco e sem modelo. A ideia vem do matching.py do PAT da Les Chats —
// restrição e orçamento são FILTRO, nunca peso: "sem glúten" que só abaixasse a nota poria um lugar
// impossível em terceiro. O que é novo aqui é a distância, a nota dos comentários e o cupom.

import { normalizarBusca } from "../lib/texto.js";

export const LIMITE_PADRAO = 5;
const RAIO_TERRA_KM = 6371;
const rad = (g) => (g * Math.PI) / 180;

/** Distância em km, em linha reta (Haversine). */
export function distanciaKm(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * RAIO_TERRA_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

const temPosicao = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng);
const igual = (a, b) => Boolean(a) && Boolean(b) && normalizarBusca(a).trim() === normalizarBusca(b).trim();

/** Quem serve comida vegana também serve quem é vegetariano. */
function atende(local, restricao) {
  const tem = local.restricoes ?? [];
  return tem.includes(restricao) || (restricao === "vegetariano" && tem.includes("vegano"));
}

// Palavra que não identifica cozinha nenhuma: "comida japonesa" tem de achar pelo "japonesa".
const GENERICAS = new Set(["comida", "restaurante", "restaurantes", "culinaria", "cozinha", "lugar", "bar", "festa", "de", "da", "do"]);

function combina(local, termo) {
  const palheiro = normalizarBusca([local.nome, local.cozinha, ...(local.tags ?? []), local.descricao].filter(Boolean).join(" "));
  const palavras = normalizarBusca(termo).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const uteis = palavras.filter((p) => !GENERICAS.has(p));
  // O radical, sem a vogal de gênero e o plural: "japonesa" acha "japonês", "italiano" acha "italiana".
  return palavras.length > 0 && (uteis.length ? uteis : palavras)
    .every((p) => palheiro.includes(p.length > 5 ? p.replace(/(?:as|os|es|a|o|e|s)$/, "") : p));
}

/** A nota puxada para 3,5 quando há poucas avaliações: um único 5 não passa à frente de vinte 4,7. */
const notaPonderada = (l) => ((l.nota ?? 0) * (l.avaliacoes ?? 0) + 3.5 * 3) / ((l.avaliacoes ?? 0) + 3);

function pontuar(l, c) {
  let pontos = notaPonderada(l) / 2;
  const motivos = [];
  if (l.distancia_km !== null) pontos += 4 * Math.exp(-l.distancia_km / 3);
  if (igual(l.bairro, c.bairroPreferido)) pontos += 1.5; // o bairro PEDIDO é filtro, abaixo
  for (const p of c.preferencias ?? []) if (combina(l, p)) { pontos += 1.5; motivos.push(p); }
  if (l.tem_cupom) { pontos += 0.75; motivos.push("tem cupom"); }
  if (c.orcamento && l.preco_medio !== null && l.preco_medio !== undefined) {
    pontos += 0.5 * Math.min(1, Math.max(0, (c.orcamento - l.preco_medio) / c.orcamento));
  }
  return { ...l, pontos: Math.round(pontos * 1000) / 1000, motivos };
}

const ORDENS = {
  relevancia: (a, b) => b.pontos - a.pontos,
  distancia: (a, b) => (a.distancia_km ?? Infinity) - (b.distancia_km ?? Infinity) || b.pontos - a.pontos,
  preco: (a, b) => (a.preco_medio ?? Infinity) - (b.preco_medio ?? Infinity) || b.pontos - a.pontos,
  nota: (a, b) => notaPonderada(b) - notaPonderada(a) || b.pontos - a.pontos,
};
export const ORDENACOES = Object.freeze(Object.keys(ORDENS));

/**
 * Os melhores locais para os critérios:
 *   {tipo, cozinha, bairro, bairroPreferido, cidade, posicao:{lat,lng}, raio_km, orcamento, restricoes[],
 *    preferencias[], data, hoje, ordenar_por}
 *
 * Duros, sempre: tipo, cidade, restrições, orçamento, data, festa que já passou. Pedido de lugar e de
 * cozinha também filtram, mas cedem quando não sobra nada — e `relaxou` diz QUAIS cederam, para a Pat
 * avisar em vez de fingir que achou o que foi pedido.
 */
export function ranquear(locais, c = {}, { limite = LIMITE_PADRAO } = {}) {
  const posicao = temPosicao(c.posicao) ? c.posicao : null;
  const possiveis = locais
    .map((l) => ({ ...l, distancia_km: posicao && temPosicao(l) ? distanciaKm(posicao, l) : null }))
    .filter((l) => {
      if (c.tipo && l.tipo !== c.tipo) return false;
      if (c.cidade && l.cidade && !igual(l.cidade, c.cidade)) return false;
      if (l.data_evento && c.hoje && l.data_evento < c.hoje) return false;
      if (c.data && l.tipo === "FESTA" && l.data_evento !== c.data) return false;
      if (c.orcamento && l.preco_medio !== null && l.preco_medio !== undefined && l.preco_medio > c.orcamento) return false;
      return (c.restricoes ?? []).every((r) => atende(l, r));
    });

  const flexiveis = [
    ["raio", c.raio_km && posicao, (l) => l.distancia_km !== null && l.distancia_km <= c.raio_km],
    ["bairro", c.bairro, (l) => igual(l.bairro, c.bairro)],
    ["cozinha", c.cozinha, (l) => combina(l, c.cozinha)],
  ].filter(([, ativo]) => ativo);

  const relaxou = [];
  let ativos = flexiveis;
  let restantes = possiveis.filter((l) => ativos.every(([, , f]) => f(l)));
  while (restantes.length === 0 && ativos.length > 0 && possiveis.length > 0) {
    relaxou.push(ativos[0][0]);
    ativos = ativos.slice(1);
    restantes = possiveis.filter((l) => ativos.every(([, , f]) => f(l)));
  }

  const ordem = ORDENS[c.ordenar_por] ?? ORDENS.relevancia;
  const ordenados = restantes.map((l) => pontuar(l, c))
    .sort((a, b) => ordem(a, b) || a.nome.localeCompare(b.nome, "pt-BR"));
  return { locais: ordenados.slice(0, limite), total: restantes.length, relaxou };
}

// O plano colado na tela → sessões. Sem modelo e sem adivinhar: lê uma sessão por linha e devolve à
// parte as linhas que não entendeu, para a pessoa conferir antes de salvar. (No WhatsApp quem lê o
// plano é o modelo; o que ele grava passa pelos mesmos esquemas.)
//
// Cada linha precisa de uma data — "12/01", "2027-01-12" — ou de um dia da semana, contado a partir de
// `inicio` (a semana 1). Um título "Semana 3" vale para as linhas abaixo dele. Descanso não é sessão.

import { somarDias } from "../lib/datas.js";
import { normalizarBusca } from "../lib/texto.js";
import { SESSAO_NOVA } from "./dominio.js";
import { segundaDe } from "./metricas.js";

const DIAS = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"];
const TIPOS = [
  ["HYROX", /\bhyrox\b/],
  ["NATACAO", /\b(natacao|nadar|nado|piscina)\b/],
  ["BIKE", /\b(bike|bicicleta|pedal|pedalar|ciclismo|spinning)\b/],
  ["FORCA", /\b(forca|fortalecimento|musculacao|academia|crossfit|funcional)\b/],
  ["PROVA", /\b(prova|corrida alvo)\b/],
  ["REGENERATIVO", /\b(regenerativ[oa]|recuperacao|solto)\b/],
  ["INTERVALADO", /\b(intervalado|tiros?|fartlek)\b|\b\d+\s*x\s*\d/],
  ["SUBIDA", /\b(subidas?|ladeiras?)\b/],
  ["LONGO", /\b(longo|longao)\b/],
  ["RITMO", /\b(ritmo|tempo run|limiar|progressivo)\b/],
];
const CORRIDA = /\b(leve|rodagem|trote|corrida|correr)\b/;
/** Só quando a linha não fala de corrida: "6 km leve + alongamento" é a corrida. */
const OUTRO = /\b(yoga|pilates|caminhada|alongamento|mobilidade|futebol|volei|beach tennis|danca|luta|boxe|jiu.?jitsu|muay.?thai)\b/;

const dois = (n) => String(n).padStart(2, "0");

function dataDaLinha(t, segunda) {
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(t);
  if (iso) return [iso[1], iso[0]];
  const br = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/.exec(t);
  if (br) {
    const monta = (ano) => `${ano}-${dois(br[2])}-${dois(br[1])}`;
    if (br[3]) return [monta(br[3].length === 2 ? `20${br[3]}` : br[3]), br[0]];
    // Sem o ano, o mais próximo do início: um plano de dezembro que entra em janeiro vira o ano.
    const ano = Number(segunda.slice(0, 4));
    return [monta(monta(ano) < segunda ? ano + 1 : ano), br[0]];
  }
  const dia = /^\W*(seg|ter|qua|qui|sex|sab|dom)(?:unda|ca|rta|nta|ta|ado|ingo)?(?:[- ]feira)?\b/.exec(t);
  return dia ? [somarDias(segunda, DIAS.indexOf(dia[1])), dia[0]] : null;
}

// "Terça, 12/01: 6 km leve" → "6 km leve": o dia já está na data. Só sai do começo da linha.
const DIA_NO_COMECO = /^[^\p{L}\p{N}]*(?:(?:seg|ter|qua|qui|sex|s[áa]b|dom)(?:unda|ça|ca|rta|nta|ta|ado|ingo)?(?:[- ]feira)?(?![\p{L}\p{N}])|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)[\s,:;.)–—-]*/iu;
const semODia = (linha) => linha.normalize("NFC").replace(/\s+/g, " ").replace(DIA_NO_COMECO, "").replace(DIA_NO_COMECO, "").trim();

function sessaoDaLinha(linha, segunda) {
  const t = normalizarBusca(linha);
  const achada = dataDaLinha(t, segunda);
  if (!achada) return null;
  const [data, trecho] = achada;
  const resto = t.replace(trecho, " ");
  const ritmo = /(\d{1,2}:[0-5]\d)\s*(?:min)?\s*\/\s*km/.exec(resto) ?? /(?:ritmo|pace|a)\s+(\d{1,2}:[0-5]\d)\b/.exec(resto);
  // Treino em partes ("2 km + 8x400m + 2 km") fica sem alvo de distância nem de tempo, só na descrição:
  // o total depende de trotes e pausas que a linha não diz.
  const series = /\d+\s*x\s*\d/.test(resto);
  const medidas = series ? "" : resto.replace(ritmo?.[0] ?? "", " ");
  const tipo = TIPOS.find(([, re]) => re.test(resto))?.[0] ?? (OUTRO.test(resto) && !CORRIDA.test(resto) ? "OUTRO" : null);
  const kms = [...medidas.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:km|k)\b/g)];
  const metros = tipo === "NATACAO" && !kms.length ? /\b(\d{1,2}\.\d{3}|\d{2,5})\s*(?:m|metros)\b/.exec(medidas) : null;
  const km = kms.length === 1 ? kms[0] : null;
  const horas = /\b(\d{1,2})\s*h\s*(\d{1,2})?/.exec(medidas);
  const minutos = /\b(\d{1,3})\s*(?:min|')/.exec(medidas);
  const total = horas ? Number(horas[1]) * 60 + Number(horas[2] ?? 0) : minutos ? Number(minutos[1]) : null;
  if (!series && !kms.length && !total && /\b(descanso|folga|off)\b/.test(resto)) return { descanso: true };
  const v = SESSAO_NOVA.safeParse({
    data,
    tipo: tipo ?? "LEVE",
    distancia_km: km ? Number(km[1].replace(",", ".")) : metros ? Number(metros[1].replace(".", "")) / 1000 : null,
    duracao: total ? `${Math.floor(total / 60)}:${dois(total % 60)}:00` : null,
    ritmo: ritmo?.[1] ?? null,
    descricao: semODia(linha).slice(0, 500) || null,
  });
  // Uma linha com data mas sem nada de treino ("12/01 dentista") não vira sessão calada.
  const temTreino = kms.length || total || series || tipo || CORRIDA.test(resto);
  return v.success && temTreino ? { sessao: v.data } : null;
}

/** {sessoes, ignoradas: [linhas]}. `inicio`: qualquer dia da semana 1. */
export function lerPlano(texto, inicio) {
  const primeira = segundaDe(inicio);
  let segunda = primeira;
  const sessoes = [];
  const ignoradas = [];
  for (const crua of String(texto ?? "").split(/\r?\n/)) {
    const linha = crua.trim();
    if (!linha) continue;
    const semana = /^\W*semana\s+(\d{1,2})\b/.exec(normalizarBusca(linha));
    if (semana && Number(semana[1]) >= 1) {
      segunda = somarDias(primeira, (Number(semana[1]) - 1) * 7);
      // Treino na mesma linha do título não é lido: vai para a lista do que ficou de fora.
      if (/\d/.test(linha.replace(/semana\s+\d+/i, ""))) ignoradas.push(linha.slice(0, 200));
      continue;
    }
    const r = sessaoDaLinha(linha, segunda);
    if (r?.sessao) sessoes.push(r.sessao);
    else if (!r) ignoradas.push(linha.slice(0, 200));
  }
  return { sessoes: sessoes.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0)), ignoradas };
}

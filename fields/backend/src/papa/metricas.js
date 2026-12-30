// Os números do Papa-léguas. Tudo puro: treinos e sessões entram, contas saem; quem lê o banco é
// servicos/papa/panorama.js. O modelo nunca calcula: ele repete o que sai daqui.
//
// A semana é de segunda a domingo. "Hoje" é sempre parâmetro.

import { somarDias } from "../lib/datas.js";
import { ehCorrida, ritmoDe } from "./dominio.js";

/** Fração do alvo que já conta como sessão feita (e não parcial). */
export const FEITA_A_PARTIR_DE = 0.9;
/** Fração das sessões da semana que a mantém na sequência. */
export const SEMANA_CUMPRIDA = 0.8;
export const META_SEMANAL_PADRAO = 3;
/** Diferença de distância em que um treino de outro dia ainda é "o mesmo" treino do plano. */
const TOLERANCIA_DISTANCIA = 0.25;

export function segundaDe(iso) {
  const dia = new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = domingo
  return somarDias(iso, -((dia + 6) % 7));
}
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const soma = (lista, f) => lista.reduce((s, x) => s + (f(x) ?? 0), 0);

// ── O plano ───────────────────────────────────────────────────────────────────

/** FEITA | PARCIAL | PERDIDA | HOJE | FUTURA. */
export function statusDaSessao(sessao, treino, hoje) {
  if (treino) {
    // Compara pela medida que o plano pediu; se o treino não a tem, vale ter treinado.
    const [alvo, feito] = sessao.distancia_m ? [sessao.distancia_m, treino.distancia_m] : [sessao.duracao_s, treino.duracao_s];
    return alvo && feito && feito < alvo * FEITA_A_PARTIR_DE ? "PARCIAL" : "FEITA";
  }
  if (sessao.data === hoje) return "HOJE";
  return sessao.data < hoje ? "PERDIDA" : "FUTURA";
}

/** Cada sessão com o status e o treino que a cumpriu. */
export function sessoesComStatus(sessoes, treinos, hoje) {
  const porSessao = new Map(treinos.filter((t) => t.sessao_id).map((t) => [t.sessao_id, t]));
  return sessoes.map((s) => {
    const treino = porSessao.get(s.id) ?? null;
    return { ...s, status: statusDaSessao(s, treino, hoje), treino };
  });
}

/**
 * Qual sessão livre este treino cumpre, ou null. No mesmo dia, a mais parecida. Em outro dia da mesma
 * semana, só uma do mesmo tipo ou de distância próxima: um trote de terça não pode gastar o longão de
 * domingo. Força só casa com força.
 */
export function casarSessao(treino, livres) {
  const compativeis = livres.filter((s) => ehCorrida(s) === ehCorrida(treino));
  const difDistancia = (s) => (s.distancia_m && treino.distancia_m ? Math.abs(s.distancia_m - treino.distancia_m) / s.distancia_m : 1);
  const custo = (s) => Math.abs(diasEntre(s.data, treino.data)) * 10 + (s.tipo === treino.tipo ? 0 : 2) + Math.min(difDistancia(s), 1);
  const candidatas = compativeis.filter((s) => s.data === treino.data ||
    (segundaDe(s.data) === segundaDe(treino.data) && (s.tipo === treino.tipo || difDistancia(s) <= TOLERANCIA_DISTANCIA)));
  return candidatas.sort((a, b) => custo(a) - custo(b))[0] ?? null;
}

// ── Semanas e sequências ──────────────────────────────────────────────────────

/** A semana que começa em `inicio`. `sessoes` já com status. */
export function resumoDaSemana(inicio, { treinos, sessoes, meta = META_SEMANAL_PADRAO }) {
  const fim = somarDias(inicio, 6);
  const naSemana = (x) => x.data >= inicio && x.data <= fim;
  const dela = treinos.filter(naSemana);
  const corridas = dela.filter(ehCorrida);
  const plano = sessoes.filter(naSemana);
  const cumpridas = plano.filter((s) => s.treino);
  return {
    inicio, fim,
    treinos: dela.length,
    distancia_m: soma(corridas, (t) => t.distancia_m),
    duracao_s: soma(dela, (t) => t.duracao_s),
    planejadas: plano.length,
    cumpridas: cumpridas.length,
    perdidas: plano.filter((s) => s.status === "PERDIDA").length,
    planejado_m: soma(plano.filter(ehCorrida), (s) => s.distancia_m),
    aderencia: plano.length ? cumpridas.length / plano.length : null,
    cumprida: plano.length ? cumpridas.length / plano.length >= SEMANA_CUMPRIDA : dela.length >= meta,
    perfeita: plano.length >= 2 && plano.every((s) => s.status === "FEITA"),
  };
}

/** Todas as semanas, da primeira com treino ou plano até a de hoje. */
export function semanasAte(hoje, dados) {
  const datas = [...dados.treinos, ...dados.sessoes].map((x) => x.data).filter((d) => d <= hoje).sort();
  const atual = segundaDe(hoje);
  const semanas = [];
  for (let s = datas.length ? segundaDe(datas[0]) : atual; s <= atual; s = somarDias(s, 7)) semanas.push(resumoDaSemana(s, dados));
  return semanas;
}

/** {atual, melhor} em semanas. A semana corrente soma quando cumprida e, até lá, não quebra nada. */
export function sequenciaDeSemanas(semanas) {
  let corrida = 0;
  let melhor = 0;
  semanas.forEach((s, i) => {
    if (s.cumprida) corrida++;
    else if (i < semanas.length - 1) corrida = 0;
    melhor = Math.max(melhor, corrida);
  });
  return { atual: corrida, melhor };
}

/** Dias seguidos com treino, terminando hoje ou ontem. */
export function diasSeguidos(treinos, hoje) {
  const dias = new Set(treinos.map((t) => t.data));
  let d = dias.has(hoje) ? hoje : somarDias(hoje, -1);
  let n = 0;
  for (; dias.has(d); d = somarDias(d, -1)) n++;
  return n;
}

// ── Recordes ──────────────────────────────────────────────────────────────────

const MARCOS_DE_RITMO = [[1000, "1 km"], [5000, "5 km"], [10000, "10 km"], [21000, "21 km"]];

/** O maior por `f`; no empate, o mais antigo (o recorde é de quem fez primeiro). */
function melhorDe(lista, f, menor = false) {
  let vencedor = null;
  for (const x of [...lista].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0))) {
    const v = f(x);
    if (v && (!vencedor || (menor ? v < vencedor.valor : v > vencedor.valor))) vencedor = { valor: v, x };
  }
  return vencedor;
}

/**
 * Os recordes pessoais: [{codigo, rotulo, unidade: "m"|"s_km", valor, data, treino_id}]. O de ritmo é a
 * MÉDIA do treino inteiro em corridas de ao menos aquela distância — não há parciais para saber o
 * melhor trecho, e o rótulo diz isso.
 */
export function recordes(treinos) {
  const corridas = treinos.filter(ehCorrida);
  const porPeriodo = (chave) => {
    const grupos = new Map();
    for (const t of corridas) grupos.set(chave(t.data), (grupos.get(chave(t.data)) ?? 0) + (t.distancia_m ?? 0));
    return [...grupos].map(([data, total]) => ({ data, total }));
  };
  const saida = [];
  const por = (codigo, rotulo, unidade, r) => {
    if (r) saida.push({ codigo, rotulo, unidade, valor: Math.round(r.valor), data: r.x.data, treino_id: r.x.id ?? null });
  };
  por("MAIS_LONGO", "Corrida mais longa", "m", melhorDe(corridas, (t) => t.distancia_m));
  por("MAIOR_SEMANA", "Maior semana", "m", melhorDe(porPeriodo(segundaDe), (s) => s.total));
  por("MAIOR_MES", "Maior mês", "m", melhorDe(porPeriodo((d) => `${d.slice(0, 7)}-01`), (s) => s.total));
  for (const [m, nome] of MARCOS_DE_RITMO) {
    por(`RITMO_${m / 1000}K`, `Melhor ritmo médio em ${nome} ou mais`, "s_km", melhorDe(corridas.filter((t) => t.distancia_m >= m), ritmoDe, true));
  }
  return saida;
}

/** Os recordes que melhoraram. A primeira marca não conta: no primeiro treino tudo seria recorde. */
export function recordesBatidos(antes, depois) {
  const velhos = new Map(antes.map((r) => [r.codigo, r]));
  return depois.filter((r) => {
    const v = velhos.get(r.codigo);
    return v && (r.unidade === "s_km" ? r.valor < v.valor : r.valor > v.valor);
  }).map((r) => ({ ...r, anterior: velhos.get(r.codigo).valor }));
}

// ── Totais ────────────────────────────────────────────────────────────────────

export function totais(treinos) {
  const corridas = treinos.filter(ehCorrida);
  const medidos = corridas.filter((t) => t.distancia_m && t.duracao_s);
  const metros = soma(medidos, (t) => t.distancia_m);
  return {
    treinos: treinos.length,
    distancia_m: soma(corridas, (t) => t.distancia_m),
    duracao_s: soma(treinos, (t) => t.duracao_s),
    ritmo_medio_s: metros ? Math.round(soma(medidos, (t) => t.duracao_s) / (metros / 1000)) : null,
  };
}

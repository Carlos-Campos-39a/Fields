// Os números do Papa-léguas. Tudo puro: treinos e sessões entram, contas saem; quem lê o banco é
// servicos/papa/panorama.js. O modelo nunca calcula: ele repete o que sai daqui.
//
// A semana é de segunda a domingo. "Hoje" é sempre parâmetro.

import { somarDias } from "../lib/datas.js";
import { normalizarBusca } from "../lib/texto.js";
import { ESTACOES, MODALIDADES, ehCorrida, modalidadeDe, ritmoDe } from "./dominio.js";

/** Fração do alvo que já conta como sessão feita (e não parcial). */
export const FEITA_A_PARTIR_DE = 0.9;
/** Fração do previsto no plano que mantém a semana na sequência. */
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
 * domingo. Cada modalidade só casa com a dela.
 */
export function casarSessao(treino, livres) {
  const compativeis = livres.filter((s) => modalidadeDe(s) === modalidadeDe(treino));
  const difDistancia = (s) => (s.distancia_m && treino.distancia_m ? Math.abs(s.distancia_m - treino.distancia_m) / s.distancia_m : 1);
  const custo = (s) => Math.abs(diasEntre(s.data, treino.data)) * 10 + (s.tipo === treino.tipo ? 0 : 2) + Math.min(difDistancia(s), 1);
  const candidatas = compativeis.filter((s) => s.data === treino.data ||
    (segundaDe(s.data) === segundaDe(treino.data) && (s.tipo === treino.tipo || difDistancia(s) <= TOLERANCIA_DISTANCIA)));
  return candidatas.sort((a, b) => custo(a) - custo(b))[0] ?? null;
}

// ── Semanas e sequências ──────────────────────────────────────────────────────

/** {CORRIDA: {treinos, distancia_m, duracao_s, planejado_m}, …}, só as modalidades que aparecem. */
function porModalidade(treinos, sessoes) {
  const saida = {};
  const de = (x) => (saida[modalidadeDe(x)] ??= { treinos: 0, distancia_m: 0, duracao_s: 0, planejado_m: 0 });
  for (const t of treinos) {
    const m = de(t);
    m.treinos++;
    m.distancia_m += t.distancia_m ?? 0;
    m.duracao_s += t.duracao_s ?? 0;
  }
  for (const s of sessoes) if (s.distancia_m) de(s).planejado_m += s.distancia_m;
  return saida;
}

/**
 * A semana que começa em `inicio`. `sessoes` já com status. Os km são só de corrida; para a sequência
 * qualquer treino conta, e o alvo é o número de sessões do plano ou, sem plano, a meta da pessoa. A
 * aderência é outra coisa: só o que o plano pedia.
 */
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
    alvo: plano.length || meta,
    cumprida: Math.max(dela.length, cumpridas.length) >= (plano.length ? plano.length * SEMANA_CUMPRIDA : meta),
    perfeita: plano.length >= 2 && plano.every((s) => s.status === "FEITA"),
    por_modalidade: porModalidade(dela, plano),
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
/** Unidades em que o recorde é o menor valor. */
const MENOR_E_MELHOR = new Set(["s_km", "s_100m", "s"]);

/** "Supino Reto" e "supino reto" são o mesmo exercício. */
export const chaveDoExercicio = (nome) => normalizarBusca(nome).replace(/[^a-z0-9]+/g, " ").trim();

/** Quilos movidos: séries × repetições × carga. */
export const volumeDe = (t) => Math.round(soma(t.exercicios ?? [], (e) => e.series * (e.repeticoes ?? 0) * (e.carga_kg ?? 0)));

/** Feita na medida oficial? Sem medida dita, é a oficial. */
const naMedida = (e) => Object.entries(ESTACOES[e.estacao]).every(([k, oficial]) => !e[k] || e[k] === oficial);
const inteira = (e) => Object.entries(ESTACOES[e.estacao]).every(([k, oficial]) => !e[k] || e[k] >= oficial);

/** O circuito todo: as oito estações na medida e, se a corrida foi dita, perto dos 8 km. */
export const hyroxCompleto = (t) => t.tipo === "HYROX" && (!t.distancia_m || t.distancia_m >= 7500) &&
  Object.keys(ESTACOES).every((c) => t.estacoes?.some((e) => e.estacao === c && inteira(e)));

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
 * Os recordes pessoais: [{codigo, modalidade, rotulo, unidade, valor, data, treino_id}]. Unidades: "m",
 * "s_km", "s_100m", "m_h" (metros por hora), "s" e "kg". O de ritmo é a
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
  let modalidade = "CORRIDA";
  const por = (codigo, rotulo, unidade, r) => {
    if (r) saida.push({ codigo, modalidade, rotulo, unidade, valor: unidade === "kg" ? r.valor : Math.round(r.valor), data: r.x.data, treino_id: r.x.id ?? null });
  };
  por("MAIS_LONGO", "Corrida mais longa", "m", melhorDe(corridas, (t) => t.distancia_m));
  por("MAIOR_SEMANA", "Maior semana", "m", melhorDe(porPeriodo(segundaDe), (s) => s.total));
  por("MAIOR_MES", "Maior mês", "m", melhorDe(porPeriodo((d) => `${d.slice(0, 7)}-01`), (s) => s.total));
  for (const [m, nome] of MARCOS_DE_RITMO) {
    por(`RITMO_${m / 1000}K`, `Melhor ritmo médio em ${nome} ou mais`, "s_km", melhorDe(corridas.filter((t) => t.distancia_m >= m), ritmoDe, true));
  }

  const da = (m) => treinos.filter((t) => modalidadeDe(t) === (modalidade = m));
  const pedais = da("BIKE");
  por("BIKE_MAIS_LONGO", "Pedal mais longo", "m", melhorDe(pedais, (t) => t.distancia_m));
  for (const m of [20, 50, 100]) {
    por(`BIKE_VELOCIDADE_${m}K`, `Maior velocidade média em ${m} km ou mais`, "m_h",
      melhorDe(pedais.filter((t) => t.distancia_m >= m * 1000 && t.duracao_s), (t) => (t.distancia_m * 3600) / t.duracao_s));
  }
  const nados = da("NATACAO");
  por("NADO_MAIS_LONGO", "Nado mais longo", "m", melhorDe(nados, (t) => t.distancia_m));
  for (const m of [400, 1000, 2000]) {
    por(`NADO_RITMO_${m}`, `Melhor ritmo médio em ${m.toLocaleString("pt-BR")} m ou mais`, "s_100m", melhorDe(nados.filter((t) => t.distancia_m >= m), (t) => ritmoDe(t) && ritmoDe(t) / 10, true));
  }
  const hyrox = da("HYROX");
  por("HYROX_COMPLETO", "Circuito completo", "s", melhorDe(hyrox.filter(hyroxCompleto), (t) => t.duracao_s, true));
  for (const c of Object.keys(ESTACOES)) {
    const tempos = hyrox.flatMap((t) => (t.estacoes ?? []).filter((e) => e.estacao === c && e.duracao_s && naMedida(e)).map((e) => ({ id: t.id, data: t.data, s: e.duracao_s })));
    por(`ESTACAO_${c}`, NOME_ESTACAO[c], "s", melhorDe(tempos, (x) => x.s, true));
  }
  modalidade = "FORCA";
  for (const e of evolucaoDeCargas(treinos)) {
    if (e.melhor) saida.push({ codigo: `CARGA_${e.chave}`, modalidade, rotulo: e.nome, unidade: "kg", valor: e.melhor.carga_kg, data: e.melhor.data, treino_id: e.melhor.treino_id });
  }
  return saida;
}

export const NOME_ESTACAO = Object.freeze({
  SKIERG: "SkiErg", SLED_PUSH: "Sled push", SLED_PULL: "Sled pull", BURPEE_BROAD_JUMP: "Burpee broad jump", REMO: "Remo",
  FARMERS_CARRY: "Farmers carry", SANDBAG_LUNGES: "Sandbag lunges", WALL_BALLS: "Wall balls", CORRIDA: "Corrida",
});

/**
 * Cada exercício com a história da carga: [{chave, nome, treinos, ultima_data, ultima, melhor, pontos}], do
 * mais recente ao mais antigo. `pontos` tem a maior carga de cada treino; `ultima`, as séries do último.
 */
export function evolucaoDeCargas(treinos) {
  const mapa = new Map();
  for (const t of [...treinos].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0))) {
    const doTreino = new Map();
    for (const e of t.exercicios ?? []) {
      const chave = chaveDoExercicio(e.nome);
      doTreino.set(chave, [...(doTreino.get(chave) ?? []), e]);
    }
    for (const [chave, itens] of doTreino) {
      const x = mapa.get(chave) ?? { chave, treinos: 0, melhor: null, pontos: [] };
      mapa.set(chave, x);
      Object.assign(x, { nome: itens.at(-1).nome, treinos: x.treinos + 1, ultima_data: t.data, ultima: itens });
      const carga = Math.max(0, ...itens.map((e) => e.carga_kg ?? 0));
      if (!carga) continue;
      x.pontos.push({ data: t.data, carga_kg: carga });
      if (carga > (x.melhor?.carga_kg ?? 0)) x.melhor = { carga_kg: carga, repeticoes: itens.find((e) => e.carga_kg === carga).repeticoes ?? null, data: t.data, treino_id: t.id ?? null };
    }
  }
  return [...mapa.values()].sort((a, b) => (a.ultima_data > b.ultima_data ? -1 : a.ultima_data < b.ultima_data ? 1 : 0));
}

/** As estações do Hyrox, na ordem da prova: [{codigo, nome, vezes, ultima_s, ultima_data}]. O melhor tempo é recorde. */
export function quadroDeEstacoes(treinos) {
  const feitas = treinos.flatMap((t) => (t.estacoes ?? []).map((e) => ({ ...e, data: t.data })));
  return Object.entries(ESTACOES).map(([codigo, medida]) => {
    const dela = feitas.filter((e) => e.estacao === codigo);
    const ultima = dela.filter((e) => e.duracao_s && naMedida(e)).at(-1);
    return { codigo, nome: NOME_ESTACAO[codigo], ...medida, vezes: dela.length, ultima_s: ultima?.duracao_s ?? null, ultima_data: ultima?.data ?? null };
  });
}

/** Os recordes que melhoraram. A primeira marca não conta: no primeiro treino tudo seria recorde. */
export function recordesBatidos(antes, depois) {
  const velhos = new Map(antes.map((r) => [r.codigo, r]));
  return depois.filter((r) => {
    const v = velhos.get(r.codigo);
    return v && (MENOR_E_MELHOR.has(r.unidade) ? r.valor < v.valor : r.valor > v.valor);
  }).map((r) => ({ ...r, anterior: velhos.get(r.codigo).valor }));
}

// ── Totais ────────────────────────────────────────────────────────────────────

/** Segundos por km no conjunto, só dos treinos com as duas medidas. */
function ritmoMedio(lista) {
  const medidos = lista.filter((t) => t.distancia_m && t.duracao_s);
  const metros = soma(medidos, (t) => t.distancia_m);
  return metros ? Math.round(soma(medidos, (t) => t.duracao_s) / (metros / 1000)) : null;
}

/** De tudo: quantos treinos e quanto tempo. Os km e o ritmo são da corrida. */
export function totais(treinos) {
  const corridas = treinos.filter(ehCorrida);
  return {
    treinos: treinos.length,
    distancia_m: soma(corridas, (t) => t.distancia_m),
    duracao_s: soma(treinos, (t) => t.duracao_s),
    ritmo_medio_s: ritmoMedio(corridas),
  };
}

/** Os totais de cada modalidade, todas, na ordem do domínio. */
export function totaisPorModalidade(treinos) {
  return MODALIDADES.map((codigo) => {
    const dela = treinos.filter((t) => modalidadeDe(t) === codigo);
    return {
      codigo, treinos: dela.length, distancia_m: soma(dela, (t) => t.distancia_m), duracao_s: soma(dela, (t) => t.duracao_s),
      ritmo_medio_s: ritmoMedio(dela), volume_kg: soma(dela, volumeDe),
    };
  });
}

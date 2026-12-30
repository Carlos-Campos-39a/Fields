// Como o Papa-léguas escreve distância, tempo, ritmo e data. Puro; testado em formato.test.js. As contas
// são do backend (papa/metricas.js): aqui só se escreve.

export const TIPO = Object.freeze({
  LEVE: "Leve", LONGO: "Longo", RITMO: "Ritmo", INTERVALADO: "Intervalado", SUBIDA: "Subida",
  REGENERATIVO: "Regenerativo", PROVA: "Prova", FORCA: "Musculação", BIKE: "Bike", NATACAO: "Natação", HYROX: "Hyrox", OUTRO: "Outra atividade",
});
/** As modalidades, na ordem das telas. `tipo`: o que um treino novo dela traz marcado. */
export const MODALIDADES = Object.freeze([
  { codigo: "CORRIDA", slug: "corrida", rotulo: "Corrida", icone: "footprints", tipo: "LEVE" },
  { codigo: "FORCA", slug: "musculacao", rotulo: "Musculação", icone: "dumbbell", tipo: "FORCA" },
  { codigo: "BIKE", slug: "bike", rotulo: "Bike", icone: "bike", tipo: "BIKE" },
  { codigo: "NATACAO", slug: "natacao", rotulo: "Natação", icone: "waves", tipo: "NATACAO" },
  { codigo: "HYROX", slug: "hyrox", rotulo: "Hyrox", icone: "timer", tipo: "HYROX" },
  { codigo: "OUTRO", slug: "outras", rotulo: "Outras", icone: "heart", tipo: "OUTRO" },
]);
const FORA_DA_CORRIDA = new Set(MODALIDADES.slice(1).map((m) => m.codigo));
export const modalidadeDe = (t) => (FORA_DA_CORRIDA.has(t.tipo) ? t.tipo : "CORRIDA");
/** Para o formulário: "Corrida: leve", "Bike". */
export const TIPOS = Object.freeze(Object.entries(TIPO).map(([k, r]) => [k, FORA_DA_CORRIDA.has(k) ? r : `Corrida: ${r.toLowerCase()}`]));

/** As estações do Hyrox, na ordem da prova, com a medida oficial. */
export const ESTACOES = Object.freeze([
  ["SKIERG", "SkiErg", "1.000 m"], ["SLED_PUSH", "Sled push", "50 m"], ["SLED_PULL", "Sled pull", "50 m"], ["BURPEE_BROAD_JUMP", "Burpee broad jump", "80 m"],
  ["REMO", "Remo", "1.000 m"], ["FARMERS_CARRY", "Farmers carry", "200 m"], ["SANDBAG_LUNGES", "Sandbag lunges", "100 m"], ["WALL_BALLS", "Wall balls", "100 repetições"],
]);

export const STATUS = Object.freeze({
  FEITA: { rotulo: "Feita", icone: "check" },
  PARCIAL: { rotulo: "Parcial", icone: null },
  PERDIDA: { rotulo: "Perdida", icone: "x" },
  HOJE: { rotulo: "Hoje", icone: "flag" },
  FUTURA: { rotulo: "A fazer", icone: null },
});

const numero = (v, casas) => v.toLocaleString("pt-BR", { maximumFractionDigits: casas });

/** 8200 → "8,2"; a partir de 100 km, sem casa. */
export const km = (m) => { const v = (m ?? 0) / 1000; return numero(v, v >= 100 ? 0 : v >= 10 ? 1 : 2); };
export const comKm = (m) => `${km(m)} km`;

/** 3900 → "1:05:00"; 2550 → "42:30". */
export function tempo(s) {
  if (s === null || s === undefined) return "";
  const dois = (n) => String(n).padStart(2, "0");
  const [h, min, seg] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), Math.round(s % 60)];
  return h ? `${h}:${dois(min)}:${dois(seg)}` : `${min}:${dois(seg)}`;
}

/** 330 → "5:30/km". */
export const ritmo = (s) => (s ? `${tempo(Math.round(s))}/km` : "");
export const metros = (m) => `${numero(m ?? 0, 0)} m`;
/** Na natação, metros; no resto, km. */
export const distancia = (modalidade, m) => (modalidade === "NATACAO" ? metros(m) : comKm(m));
/** `s` em segundos por km, escrito como se fala em cada modalidade: "5:30/km", "28,4 km/h", "1:50/100 m". */
export function intensidade(modalidade, s) {
  if (!s) return "";
  if (modalidade === "BIKE") return `${numero(3600 / s, 1)} km/h`;
  if (modalidade === "NATACAO") return `${tempo(Math.round(s / 10))}/100 m`;
  return modalidade === "CORRIDA" ? ritmo(s) : "";
}
export const ritmoDoTreino = (t) => (t.distancia_m && t.duracao_s ? intensidade(modalidadeDe(t), t.duracao_s / (t.distancia_m / 1000)) : "");

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
export const quilos = (v) => `${numero(v, 1)} kg`;
export const contar = (n) => plural(n, "treino", "treinos");

/** "Leve"; "Musculação, peito"; "Yoga". */
export function nomeDoTreino(t) {
  if (!t.atividade) return TIPO[t.tipo];
  return t.tipo === "OUTRO" ? t.atividade : `${TIPO[t.tipo]}, ${t.atividade}`;
}

/** A medida que resume o treino e o que vem embaixo dela. */
export function medidasDoTreino(t) {
  const principal = [
    t.distancia_m && t.tipo !== "HYROX" ? distancia(modalidadeDe(t), t.distancia_m) : null,
    t.tipo === "FORCA" && t.exercicios?.length ? plural(new Set(t.exercicios.map((e) => e.nome.toLowerCase())).size, "exercício", "exercícios") : null,
    tempo(t.duracao_s) || null,
    t.estacoes?.length ? plural(new Set(t.estacoes.map((e) => e.estacao)).size, "estação", "estações") : null,
  ].filter(Boolean);
  return [principal[0] ?? "", [...principal.slice(1), ritmoDoTreino(t), t.volume_kg ? quilos(t.volume_kg) : null].filter(Boolean).join(" · ")];
}

/** O que foi feito na semana, por modalidade: "2 treinos, 60 km". */
export const resumoDaModalidade = (codigo, m) =>
  [contar(m.treinos), m.distancia_m && codigo !== "HYROX" ? distancia(codigo, m.distancia_m) : m.duracao_s && tempo(m.duracao_s)].filter(Boolean).join(", ");

// ── Datas de calendário (sem fuso) ────────────────────────────────────────────

const em = (iso) => new Date(`${iso}T12:00:00Z`);
const escreve = (iso, opcoes) => em(iso).toLocaleDateString("pt-BR", { timeZone: "UTC", ...opcoes }).replaceAll(".", "");
export const diaMes = (iso) => escreve(iso, { day: "2-digit", month: "2-digit" });
export const diaSemana = (iso) => escreve(iso, { weekday: "short" });
/** "ter, 12/01". */
export const dataCurta = (iso) => `${diaSemana(iso)}, ${diaMes(iso)}`;
export const dataLonga = (iso) => escreve(iso, { day: "numeric", month: "long", year: "numeric" });
export const mesAno = (iso) => escreve(iso, { month: "long", year: "numeric" });
export const somarDias = (iso, n) => new Date(em(iso).getTime() + n * 86_400_000).toISOString().slice(0, 10);
export const segundaDe = (iso) => somarDias(iso, -((em(iso).getUTCDay() + 6) % 7));
export const diasEntre = (a, b) => Math.round((em(b) - em(a)) / 86_400_000);

/** "hoje", "amanhã", "ontem", ou a data curta. */
export function quando(iso, hoje) {
  return { 0: "hoje", 1: "amanhã", [-1]: "ontem" }[diasEntre(hoje, iso)] ?? dataCurta(iso);
}

/** O alvo de uma sessão: "8 km a 5:20/km", "40:00", ou "". */
export function alvo(s) {
  const medida = s.distancia_m ? distancia(modalidadeDe(s), s.distancia_m) : s.duracao_s ? tempo(s.duracao_s) : "";
  return [medida, s.ritmo_s && `a ${s.tipo === "NATACAO" ? `${tempo(s.ritmo_s)}/100 m` : ritmo(s.ritmo_s)}`].filter(Boolean).join(" ");
}

/** A descrição, quando diz mais do que o tipo e o alvo já dizem ("8 km leve a 6:10/km" não diz). */
export function detalhe(s) {
  const resto = (s.descricao ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/\d+:\d{2}(:\d{2})?\s*(min)?\s*(\/\s*km)?|\d+([.,]\d+)?\s*k?m\b/g, " ")
    .replace(/\b(leve|longo|longao|ritmo|regenerativo|prova|corrida|rodagem|musculacao|bike|pedal|natacao|nadar|hyrox|de|a|em|no|pace)\b/g, " ");
  return /[a-z0-9]/.test(resto) ? s.descricao : "";
}

const VALOR = {
  m: (r) => distancia(r.modalidade, r.valor), s_km: (r) => ritmo(r.valor), s_100m: (r) => `${tempo(r.valor)}/100 m`,
  m_h: (r) => `${numero(r.valor / 1000, 1)} km/h`, s: (r) => tempo(r.valor), kg: (r) => quilos(r.valor),
};
export const valorDoRecorde = (r) => VALOR[r.unidade](r);

/** "MAIOR_SEMANA" tem data de período, não de treino. */
export function dataDoRecorde(r) {
  if (r.codigo === "MAIOR_SEMANA") return `semana de ${diaMes(r.data)}`;
  return r.codigo === "MAIOR_MES" ? mesAno(r.data) : dataCurta(r.data);
}

export const progresso = (c) => (c.unidade === "m" ? `${km(c.atual)} de ${km(c.alvo)} km` : `${c.atual} de ${c.alvo} ${c.unidade}`);

/** O que a tela conta depois de salvar um treino. */
export function comemorar(d) {
  const partes = [
    d.conquistas?.length ? `Medalha nova: ${d.conquistas.map((c) => c.nome).join(", ")}.` : null,
    d.recordes?.length ? `Recorde: ${d.recordes.map((r) => `${r.rotulo.toLowerCase()}, ${valorDoRecorde(r)}`).join("; ")}.` : null,
  ].filter(Boolean);
  return partes.length ? partes.join(" ") : "Treino salvo.";
}

// ── Do banco para o formulário ────────────────────────────────────────────────

const virgula = (n) => String(n).replace(".", ",");
const distanciaParaForm = (t) => ({ distancia_km: t.distancia_m ? virgula(t.distancia_m / 1000) : "", distancia_metros: t.distancia_m ?? "" });
export const treinoParaForm = (t) => ({
  ...t, ...distanciaParaForm(t), duracao: tempo(t.duracao_s), exercicios: exerciciosEmTexto(t.exercicios),
  ...Object.fromEntries(ESTACOES.map(([c]) => [c, tempo(t.estacoes?.find((e) => e.estacao === c)?.duracao_s)])),
});
export const sessaoParaForm = (s) => ({ ...s, ...distanciaParaForm(s), duracao: tempo(s.duracao_s), ritmo: tempo(s.ritmo_s) });

/** A natação tem campo em metros; a API recebe sempre km. */
export function semMetros({ distancia_metros: m, ...v }) {
  if (v.tipo !== "NATACAO") return v;
  return { ...v, distancia_km: typeof m === "number" ? m / 1000 : m }; // texto torto segue torto, para a API recusar
}

/** "Supino reto 3x10 60 kg, 1x6 62,5 kg", uma linha por exercício. */
export function exerciciosEmTexto(itens) {
  const linhas = [];
  for (const e of itens ?? []) {
    const bloco = [e.repeticoes || e.duracao_s ? `${e.series}x${e.repeticoes ?? tempo(e.duracao_s)}` : `${e.series} séries`, e.carga_kg && `${virgula(e.carga_kg)} kg`].filter(Boolean).join(" ");
    const ultima = linhas.at(-1);
    if (ultima?.nome === e.nome) ultima.blocos.push(bloco);
    else linhas.push({ nome: e.nome, blocos: [bloco] });
  }
  return linhas.map((l) => `${l.nome} ${l.blocos.join(", ")}`).join("\n");
}

const BLOCO = /(\d+)\s*(?:s[ée]ries?\b|x\s*(\d+:\d{2}|\d+)(?:\s*(seg|s|min)\b)?)(?:\s*(?:de|com|a|@)?\s*(\d+(?:[.,]\d+)?)\s*kg)?/gi;

/** O contrário: {itens, ruins}. Linha com sobra que não se entende vai inteira para `ruins`: nada some calado. */
export function lerExercicios(texto) {
  const itens = [];
  const ruins = [];
  for (const linha of (texto ?? "").split("\n").map((l) => l.trim()).filter(Boolean)) {
    const blocos = [...linha.matchAll(BLOCO)];
    const nome = blocos.length ? linha.slice(0, blocos[0].index).replace(/[\s:–—-]+$/, "") : "";
    const sobra = blocos.length ? linha.slice(blocos[0].index).replace(BLOCO, "").replace(/[\s,;+.]|\be\b/g, "") : linha;
    if (!nome || sobra) { ruins.push(linha); continue; }
    for (const [, series, quanto, unidade, carga] of blocos) {
      const emTempo = quanto && (unidade || quanto.includes(":"));
      const segundos = unidade?.toLowerCase() === "min" ? Number(quanto) * 60 : Number(quanto);
      itens.push({
        nome, series: Number(series), ...(quanto && !emTempo ? { repeticoes: Number(quanto) } : {}),
        ...(emTempo ? { duracao: quanto.includes(":") ? quanto : tempo(segundos) } : {}), ...(carga ? { carga_kg: Number(carga.replace(",", ".")) } : {}),
      });
    }
  }
  return { itens, ruins };
}

/** Os tempos do formulário por cima das estações que o treino já tinha: distância, carga e a corrida entre elas ficam. */
export function juntarEstacoes(atuais, tempos) {
  const lista = (atuais ?? []).map(({ duracao_s, ...e }) => ({ ...e, ...(duracao_s ? { duracao: tempo(duracao_s) } : {}) }));
  for (const [codigo] of ESTACOES) {
    const dela = lista.find((e) => e.estacao === codigo);
    if (dela && tempos[codigo]) dela.duracao = tempos[codigo];
    else if (dela) delete dela.duracao;
    else if (tempos[codigo]) lista.push({ estacao: codigo, duracao: tempos[codigo] });
  }
  return lista;
}

/** Só o que mudou: na API, mandar `sessao_id: null` quer dizer "este treino é fora do plano". */
export function mudancas(antes, depois) {
  const igual = (a, b) => String(a ?? "").replace(",", ".") === String(b ?? "").replace(",", ".");
  return Object.fromEntries(Object.entries(depois).filter(([k, v]) => !igual(antes[k], v)));
}

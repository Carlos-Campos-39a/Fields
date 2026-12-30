// Como o Papa-léguas escreve distância, tempo, ritmo e data. Puro; testado em formato.test.js. As contas
// são do backend (papa/metricas.js): aqui só se escreve.

export const TIPO = Object.freeze({
  LEVE: "Leve", LONGO: "Longo", RITMO: "Ritmo", INTERVALADO: "Intervalado", SUBIDA: "Subida",
  REGENERATIVO: "Regenerativo", PROVA: "Prova", FORCA: "Força", OUTRO: "Outro",
});
export const TIPOS = Object.freeze(Object.entries(TIPO));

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
export const ritmoDoTreino = (t) => (t.distancia_m && t.duracao_s ? ritmo(t.duracao_s / (t.distancia_m / 1000)) : "");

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
  const medida = s.distancia_m ? comKm(s.distancia_m) : s.duracao_s ? tempo(s.duracao_s) : "";
  return [medida, s.ritmo_s && `a ${ritmo(s.ritmo_s)}`].filter(Boolean).join(" ");
}

/** A descrição, quando diz mais do que o tipo e o alvo já dizem ("8 km leve a 6:10/km" não diz). */
export function detalhe(s) {
  const resto = (s.descricao ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/\d+:\d{2}(:\d{2})?\s*(min)?\s*(\/\s*km)?|\d+([.,]\d+)?\s*km\b/g, " ")
    .replace(/\b(leve|longo|longao|ritmo|regenerativo|prova|corrida|rodagem|de|a|em|no|pace)\b/g, " ");
  return /[a-z0-9]/.test(resto) ? s.descricao : "";
}

export const valorDoRecorde = (r) => (r.unidade === "m" ? comKm(r.valor) : ritmo(r.valor));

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

const kmDoCampo = (m) => (m ? String(m / 1000).replace(".", ",") : "");
export const treinoParaForm = (t) => ({ ...t, distancia_km: kmDoCampo(t.distancia_m), duracao: tempo(t.duracao_s) });
export const sessaoParaForm = (s) => ({ ...s, distancia_km: kmDoCampo(s.distancia_m), duracao: tempo(s.duracao_s), ritmo: tempo(s.ritmo_s) });

/** Só o que mudou: na API, mandar `sessao_id: null` quer dizer "este treino é fora do plano". */
export function mudancas(antes, depois) {
  const igual = (a, b) => String(a ?? "").replace(",", ".") === String(b ?? "").replace(",", ".");
  return Object.fromEntries(Object.entries(depois).filter(([k, v]) => !igual(antes[k], v)));
}

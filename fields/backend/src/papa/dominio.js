// O domínio do Papa-léguas (o bot de corrida): enums, unidades e a validação do que entra pela API e
// pelas ferramentas do bot — os MESMOS esquemas nos dois caminhos, então o que a tela aceita o bot
// aceita. Separado do domínio do Fields de propósito: o bot não lê nem escreve nada dele.
//
// Unidades: no banco, metros, segundos e segundos por km (inteiros). Na entrada, o que gente escreve:
// "8.5" km, "42:30", "5:30"/km. A conversão mora só aqui.

import { z } from "zod";

export const TIPOS_TREINO = Object.freeze(["LEVE", "LONGO", "RITMO", "INTERVALADO", "SUBIDA", "REGENERATIVO", "PROVA", "FORCA", "OUTRO"]);
export const PAPEIS = Object.freeze(["CORREDOR", "PAPA"]);
export const ORIGENS_TREINO = Object.freeze(["CHAT", "TELA"]);
export const MODOS_PLANO = Object.freeze(["NOVO", "ACRESCENTAR", "SUBSTITUIR_SEMANAS"]);
export const SESSOES_MAX = 200;
export const LIMITE_KM_PADRAO = 600;

/** Fora desta faixa de ritmo médio, a distância ou o tempo foi entendido errado ("1:05" por 1h05). */
export const RITMO_MIN_S = 130;
export const RITMO_MAX_S = 1500;

export const DATA = /^\d{4}-\d{2}-\d{2}$/;
const DURACAO = /^(?:\d{1,2}:[0-5]\d:[0-5]\d|\d{1,3}:[0-5]\d)$/;
const RITMO = /^\d{1,2}:[0-5]\d$/;

/** FORCA é o único tipo que não é corrida: não soma km nem gasta tênis. */
export const ehCorrida = (t) => t.tipo !== "FORCA";

// ── Unidades ──────────────────────────────────────────────────────────────────

/** "1:05:00" → 3900; "42:30" → 2550 (duas partes são sempre minutos e segundos). */
export function segundosDe(texto) {
  if (texto === null || texto === undefined) return null;
  return String(texto).split(":").reduce((soma, p) => soma * 60 + Number(p), 0);
}

/** 3900 → "1:05:00"; 2550 → "42:30". */
export function duracaoEmTexto(s) {
  if (s === null || s === undefined) return null;
  const [h, m, seg] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
  const dois = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${dois(m)}:${dois(seg)}` : `${m}:${dois(seg)}`;
}

/** 330 → "5:30/km". */
export const ritmoEmTexto = (s) => (s === null || s === undefined ? null : `${duracaoEmTexto(Math.round(s))}/km`);

/** Segundos por km, ou null sem distância e tempo. */
export const ritmoDe = (t) => (t.distancia_m && t.duracao_s ? t.duracao_s / (t.distancia_m / 1000) : null);

/** Metros → km com até 2 casas. */
export const km = (m) => (m === null || m === undefined ? null : Math.round(m / 10) / 100);

// ── Validação ─────────────────────────────────────────────────────────────────
//
// Só tipos simples (sem transform nem preprocess): os mesmos esquemas viram o JSON Schema das
// ferramentas. Campo ausente = não mexer; null = apagar.

export const dataReal = z.string().regex(DATA).refine((v) => {
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
});
const texto = (max) => z.string().trim().max(max);
const obrigatorio = (max) => z.string().trim().min(1).max(max);
const id = z.string().min(1).max(64);

const CAMPOS_TREINO = {
  data: dataReal.describe("Dia do treino, AAAA-MM-DD."),
  hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullish().describe("Hora em que começou, HH:MM, só se a pessoa disse."),
  tipo: z.enum(TIPOS_TREINO).describe("LEVE é a rodagem comum; RITMO, o tempo run; INTERVALADO, os tiros; FORCA, musculação."),
  distancia_km: z.number().positive().max(300).nullish(),
  duracao: z.string().regex(DURACAO).nullish().describe("Tempo total em h:mm:ss, sempre com as três partes: 42 min e meio é 0:42:30."),
  fc_media: z.number().int().min(40).max(230).nullish(),
  elevacao_m: z.number().int().min(0).max(10000).nullish(),
  esforco: z.number().int().min(1).max(10).nullish().describe("Esforço percebido, 1 a 10, só se a pessoa disse."),
  sensacao: texto(300).nullish().describe("Como a pessoa se sentiu, nas palavras dela."),
  observacao: texto(500).nullish(),
  tenis_id: id.nullish().describe("O id do tênis. Omitido, vale o principal."),
  sessao_id: id.nullish().describe("A sessão do plano que este treino cumpre. Omitida, o sistema casa sozinho."),
  fora_do_plano: z.boolean().optional().describe("true quando a pessoa diz que não era o treino do plano."),
};
const CAMPOS_SESSAO = {
  data: dataReal,
  tipo: z.enum(TIPOS_TREINO),
  distancia_km: z.number().positive().max(300).nullish(),
  duracao: z.string().regex(DURACAO).nullish().describe("h:mm:ss"),
  ritmo: z.string().regex(RITMO).nullish().describe("Ritmo alvo por km, m:ss."),
  descricao: texto(500).nullish().describe("O treino como a pessoa escreveu: séries, pausas, zonas."),
};
const CAMPOS_TENIS = {
  nome: obrigatorio(80),
  km_inicial: z.number().min(0).max(5000).nullish().describe("Quanto já rodou antes de ser cadastrado."),
  limite_km: z.number().positive().max(5000).nullish(),
  principal: z.boolean().optional(),
};
const CAMPOS_DOR = {
  parte: obrigatorio(60).describe("Onde dói, com o lado se a pessoa disse: 'joelho direito'."),
  intensidade: z.number().int().min(1).max(10).nullish(),
  nota: texto(500).nullish(),
  desde: dataReal.nullish(),
};

const parcial = (campos) => Object.fromEntries(Object.entries(campos).map(([k, s]) => [k, s.optional()]));
export const TREINO_NOVO = z.strictObject(CAMPOS_TREINO);
export const TREINO_EDICAO = z.strictObject(parcial(CAMPOS_TREINO));
export const SESSAO_NOVA = z.strictObject(CAMPOS_SESSAO);
export const SESSAO_EDICAO = z.strictObject(parcial(CAMPOS_SESSAO));
export const PLANO_NOVO = z.strictObject({
  modo: z.enum(MODOS_PLANO).describe("NOVO arquiva o plano atual e começa outro; ACRESCENTAR soma ao atual; SUBSTITUIR_SEMANAS troca " +
    "o que ainda não foi feito nas semanas das datas enviadas."),
  nome: texto(120).nullish(),
  objetivo: texto(300).nullish(),
  prova_data: dataReal.nullish(),
  sessoes: z.array(SESSAO_NOVA).min(1).max(SESSOES_MAX),
});
export const TENIS_NOVO = z.strictObject(CAMPOS_TENIS);
export const TENIS_EDICAO = z.strictObject({ ...parcial(CAMPOS_TENIS), aposentado: z.boolean().optional() });
export const DOR_NOVA = z.strictObject(CAMPOS_DOR);
export const DOR_EDICAO = z.strictObject({ ...parcial(CAMPOS_DOR), resolvida: z.boolean().optional() });
export const PERFIL = z.strictObject({
  objetivo: texto(300).nullish(),
  meta_treinos_semana: z.number().int().min(1).max(14).nullish()
    .describe("Quantos treinos por semana a pessoa quer fazer. Vale para a sequência nas semanas sem plano."),
  observacoes: texto(500).nullish(),
});

/** {ok, valor} ou a recusa DADOS_INVALIDOS com os nomes dos campos. */
export function validar(esquema, dados) {
  const v = esquema.safeParse(dados ?? {});
  if (v.success) return { ok: true, valor: v.data };
  return invalido(...new Set(v.error.issues.map((i) => i.path.join(".") || i.keys?.join(",") || "(raiz)")));
}
export const invalido = (...campos) => ({ ok: false, motivo: "DADOS_INVALIDOS", campos });

/** Os campos de gente → colunas. Só os presentes. */
export function paraColunas({ distancia_km, duracao, ritmo, ...resto }) {
  const c = { ...resto };
  if (distancia_km !== undefined) c.distancia_m = distancia_km === null ? null : Math.round(distancia_km * 1000);
  if (duracao !== undefined) c.duracao_s = segundosDe(duracao);
  if (ritmo !== undefined) c.ritmo_s = segundosDe(ritmo);
  return c;
}

/** O que só se confere com o treino inteiro: a medida mínima, a data e um ritmo de gente. */
export function conferirTreino(t, hoje) {
  if (t.data > hoje) return { ok: false, motivo: "DATA_FUTURA", campos: ["data"] };
  if (!t.distancia_m && !t.duracao_s) return { ok: false, motivo: "SEM_MEDIDA", campos: ["distancia_km", "duracao"] };
  const ritmo = ehCorrida(t) ? ritmoDe(t) : null;
  if (ritmo !== null && (ritmo < RITMO_MIN_S || ritmo > RITMO_MAX_S)) {
    return { ok: false, motivo: "RITMO_IMPLAUSIVEL", campos: ["distancia_km", "duracao"] };
  }
  return { ok: true };
}

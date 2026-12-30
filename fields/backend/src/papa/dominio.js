// O domínio do Papa-léguas (o bot de treino): enums, unidades e a validação do que entra pela API e
// pelas ferramentas do bot — os MESMOS esquemas nos dois caminhos, então o que a tela aceita o bot
// aceita. Separado do domínio do Fields de propósito: o bot não lê nem escreve nada dele.
//
// Unidades: no banco, metros, segundos e segundos por km (inteiros). Na entrada, o que gente escreve:
// "8.5" km, "42:30", "5:30"/km. A conversão mora só aqui.

import { z } from "zod";

export const TIPOS_TREINO = Object.freeze(["LEVE", "LONGO", "RITMO", "INTERVALADO", "SUBIDA", "REGENERATIVO", "PROVA", "FORCA", "BIKE", "NATACAO", "HYROX", "OUTRO"]);
export const MODALIDADES = Object.freeze(["CORRIDA", "FORCA", "BIKE", "NATACAO", "HYROX", "OUTRO"]);
const SEM_SER_CORRIDA = new Set(MODALIDADES.slice(1));
/** A modalidade sai do tipo: os sete tipos de corrida são CORRIDA; os outros têm o próprio nome. */
export const modalidadeDe = (t) => (SEM_SER_CORRIDA.has(t.tipo) ? t.tipo : "CORRIDA");

/** As oito estações do Hyrox, na ordem da prova, com a medida oficial. Entre elas corre-se 1 km. */
export const ESTACOES = Object.freeze({
  SKIERG: { distancia_m: 1000 }, SLED_PUSH: { distancia_m: 50 }, SLED_PULL: { distancia_m: 50 }, BURPEE_BROAD_JUMP: { distancia_m: 80 },
  REMO: { distancia_m: 1000 }, FARMERS_CARRY: { distancia_m: 200 }, SANDBAG_LUNGES: { distancia_m: 100 }, WALL_BALLS: { repeticoes: 100 },
});
/** O trecho corrido entra na mesma lista das estações, para guardar os parciais na ordem. */
export const TRECHOS_HYROX = Object.freeze([...Object.keys(ESTACOES), "CORRIDA"]);
export const PAPEIS = Object.freeze(["CORREDOR", "PAPA"]);
export const ORIGENS_TREINO = Object.freeze(["CHAT", "TELA"]);
export const MODOS_PLANO = Object.freeze(["NOVO", "ACRESCENTAR", "SUBSTITUIR_SEMANAS"]);
export const SESSOES_MAX = 200;
export const LIMITE_KM_PADRAO = 600;

/** Segundos por km. Fora da faixa, a distância ou o tempo foi entendido errado ("1:05" por 1h05). */
const RITMO_POSSIVEL = Object.freeze({ CORRIDA: [130, 1500], BIKE: [40, 900], NATACAO: [400, 6000] });

export const DATA = /^\d{4}-\d{2}-\d{2}$/;
const DURACAO = /^(?:\d{1,2}:[0-5]\d:[0-5]\d|\d{1,3}:[0-5]\d)$/;
const RITMO = /^\d{1,2}:[0-5]\d$/;

/** Só corrida soma nos km, nos recordes de corrida e no tênis. */
export const ehCorrida = (t) => modalidadeDe(t) === "CORRIDA";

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

/** O ritmo na unidade da modalidade: "5:30/km", "28.4 km/h", "1:50/100 m". `s` em segundos por km. */
export function intensidadeEmTexto(modalidade, s) {
  if (!s) return null;
  if (modalidade === "BIKE") return `${Math.round(36000 / s) / 10} km/h`;
  if (modalidade === "NATACAO") return `${duracaoEmTexto(Math.round(s / 10))}/100 m`;
  return modalidade === "CORRIDA" ? ritmoEmTexto(s) : null;
}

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

const EXERCICIO = z.strictObject({
  nome: obrigatorio(80).describe("O nome do exercício. Se já está em exercicios_conhecidos, use a mesma grafia."),
  series: z.number().int().min(1).max(50),
  repeticoes: z.number().int().min(1).max(1000).nullish().describe("Repetições de cada série."),
  carga_kg: z.number().positive().max(1000).nullish().describe("A carga que a pessoa disse. Sem peso externo, omita."),
  duracao: z.string().regex(DURACAO).nullish().describe("Tempo de cada série, h:mm:ss, em exercício de tempo (prancha)."),
});
const ESTACAO = z.strictObject({
  estacao: z.enum(TRECHOS_HYROX).describe("REMO é o rowing; CORRIDA, um trecho corrido entre as estações."),
  duracao: z.string().regex(DURACAO).nullish().describe("h:mm:ss"),
  distancia_m: z.number().int().positive().max(42000).nullish().describe("Só se foi diferente da oficial."),
  repeticoes: z.number().int().positive().max(2000).nullish(),
  carga_kg: z.number().positive().max(1000).nullish(),
});
const exercicios = z.array(EXERCICIO).max(60);
const estacoes = z.array(ESTACAO).max(40);
/** O que se soma a um treino já gravado: quem está na academia conta um exercício por vez. */
export const MAIS_ITENS = Object.freeze({
  mais_exercicios: exercicios.optional().describe("Exercícios a SOMAR aos que o treino já tem."),
  mais_estacoes: estacoes.optional().describe("Estações a SOMAR às que o treino já tem."),
});

const CAMPOS_TREINO = {
  data: dataReal.describe("Dia do treino, AAAA-MM-DD."),
  hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullish().describe("Hora em que começou, HH:MM, só se a pessoa disse."),
  atividade: texto(60).nullish().describe("Em OUTRO, qual foi: yoga, caminhada, futebol. Em FORCA, o foco: perna, peito."),
  tipo: z.enum(TIPOS_TREINO).describe("Corrida: LEVE (a rodagem comum), LONGO, RITMO (tempo run), INTERVALADO (tiros), SUBIDA, REGENERATIVO, PROVA. " +
    "FORCA é musculação, funcional ou crossfit; BIKE, NATACAO e HYROX são o que dizem; OUTRO, qualquer outra atividade."),
  distancia_km: z.number().positive().max(1000).nullish().describe("Em km também na natação: 1500 m é 1.5. No HYROX, o total corrido."),
  exercicios: exercicios.nullish().describe("Só em FORCA, HYROX e OUTRO. 3x10 com 60 kg é um item; carga diferente em cada série, um item por carga."),
  estacoes: estacoes.nullish().describe("Só em HYROX: as estações feitas, na ordem."),
  duracao: z.string().regex(DURACAO).nullish().describe("Tempo total em h:mm:ss, sempre com as três partes: 42 min e meio é 0:42:30."),
  fc_media: z.number().int().min(40).max(230).nullish(),
  elevacao_m: z.number().int().min(0).max(10000).nullish(),
  esforco: z.number().int().min(1).max(10).nullish().describe("Esforço percebido, 1 a 10, só se a pessoa disse."),
  sensacao: texto(300).nullish().describe("Como a pessoa se sentiu, nas palavras dela."),
  observacao: texto(500).nullish(),
  tenis_id: id.nullish().describe("O id do tênis, só em corrida. Omitido, vale o principal."),
  sessao_id: id.nullish().describe("A sessão do plano que este treino cumpre. Omitida, o sistema casa sozinho."),
  fora_do_plano: z.boolean().optional().describe("true quando a pessoa diz que não era o treino do plano."),
};
const CAMPOS_SESSAO = {
  data: dataReal,
  tipo: z.enum(TIPOS_TREINO),
  distancia_km: z.number().positive().max(1000).nullish(),
  duracao: z.string().regex(DURACAO).nullish().describe("h:mm:ss"),
  ritmo: z.string().regex(RITMO).nullish().describe("Ritmo alvo, m:ss: por km na corrida, por 100 m na natação."),
  descricao: texto(500).nullish().describe("O treino como a pessoa escreveu: séries, exercícios, pausas, zonas."),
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

/** Exercícios e estações, com o tempo em segundos e sem campo vazio. */
export const itensParaColuna = (itens) => itens.map(({ duracao, ...i }) =>
  Object.fromEntries(Object.entries({ ...i, duracao_s: segundosDe(duracao) }).filter(([, v]) => v !== null && v !== undefined)));

/** Os campos de gente → colunas. Só os presentes. */
export function paraColunas({ distancia_km, duracao, ritmo, ...resto }) {
  const c = { ...resto };
  if (distancia_km !== undefined) c.distancia_m = distancia_km === null ? null : Math.round(distancia_km * 1000);
  if (duracao !== undefined) c.duracao_s = segundosDe(duracao);
  if (ritmo !== undefined) c.ritmo_s = segundosDe(ritmo);
  for (const k of ["exercicios", "estacoes"]) if (c[k] !== undefined) c[k] = c[k]?.length ? itensParaColuna(c[k]) : null;
  return c;
}

const ACEITA_EXERCICIOS = ["FORCA", "HYROX", "OUTRO"];
const ACEITA_ESTACOES = ["HYROX"];

/** O treino mudou de tipo: larga o que só o tipo antigo tinha. */
export const semSobras = (t) => ({
  ...t,
  exercicios: ACEITA_EXERCICIOS.includes(t.tipo) ? t.exercicios : null,
  estacoes: ACEITA_ESTACOES.includes(t.tipo) ? t.estacoes : null,
  tenis_id: ehCorrida(t) ? t.tenis_id : null,
});

/** O que só se confere com o treino inteiro: a medida mínima, a data e um ritmo de gente. */
export function conferirTreino(t, hoje) {
  if (t.data > hoje) return { ok: false, motivo: "DATA_FUTURA", campos: ["data"] };
  const fora = [["exercicios", ACEITA_EXERCICIOS], ["estacoes", ACEITA_ESTACOES]].filter(([k, tipos]) => t[k]?.length && !tipos.includes(t.tipo));
  if (fora.length) return invalido(...fora.map(([k]) => k));
  if (!t.distancia_m && !t.duracao_s && !t.exercicios?.length && !t.estacoes?.length) return { ok: false, motivo: "SEM_MEDIDA", campos: ["distancia_km", "duracao"] };
  const [min, max] = RITMO_POSSIVEL[modalidadeDe(t)] ?? [0, Infinity];
  const ritmo = ritmoDe(t);
  if (ritmo !== null && (ritmo < min || ritmo > max)) {
    return { ok: false, motivo: "RITMO_IMPLAUSIVEL", campos: ["distancia_km", "duracao"] };
  }
  return { ok: true };
}

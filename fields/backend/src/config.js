// Configuração lida do ambiente e validada no boot. Falha cedo, com a lista dos NOMES que faltam —
// nunca imprime valor.

import { lerHashSenha } from "./auth/sessao.js";
import { ORFAO_APOS_MIN } from "./servicos/turnos.js";

export class ErroConfig extends Error {
  constructor(problemas) {
    const partes = [];
    if (problemas.faltando.length) partes.push(`faltando: ${problemas.faltando.join(", ")}`);
    if (problemas.curtas.length) partes.push(`curtas demais (mínimo 32 caracteres): ${problemas.curtas.join(", ")}`);
    if (problemas.invalidas.length) partes.push(`formato inválido: ${problemas.invalidas.join(", ")}`);
    super(`Configuração inválida — ${partes.join("; ")}. Veja fields/backend/.env.example.`);
    this.name = "ErroConfig";
    this.problemas = problemas;
  }
}

const OBRIGATORIAS = ["DATABASE_URL", "FIELDS_SENHA_HASH", "FIELDS_SEGREDO_SESSAO", "FIELDS_API_TOKEN"];
const MINIMO_32 = ["FIELDS_SEGREDO_SESSAO", "FIELDS_API_TOKEN"];

/** "scrypt$<N>$<r>$<p>$<sal base64>$<hash base64>" (scripts/hash-senha.mjs). */
export function formatoHashValido(valor) {
  return lerHashSenha(valor) !== null; // a MESMA leitura que o login usa
}

// ─── A2b · o motor do agente ───
//
// As mesmas grafias de flag da ontologia (AGENTE_SOMENTE_LEITURA): "true", "1", "sim", "on".
const FLAG_LIGADA = new Set(["1", "true", "sim", "on"]);
export const flagLigada = (valor) => FLAG_LIGADA.has(String(valor ?? "").trim().toLowerCase());

/** Os níveis de `output_config.effort` que o Opus 5.5 aceita. */
export const EFFORTS = Object.freeze(["low", "medium", "high", "xhigh", "max"]);

// Os padrões ficam aqui, num lugar só: o .env.example os documenta, e o teste de config os cobra.
//   - effort POR CANAL e fixo dentro da sessão: trocar o effort entre chamadas invalida o cache das
//     mensagens. No WhatsApp, `low` (latência); na tela, `medium` (o padrão do modelo, explícito).
//   - orçamento: a tela espera por consulta periódica (60 s); o POST da Les Chats tem 120 s, e os
//     100 s deixam folga para a resposta voltar antes do corte dela.
export const PADROES_AGENTE = Object.freeze({
  AGENTE_MODELO: "claude-opus-5-5",
  AGENTE_EFFORT_WEB: "medium",
  AGENTE_EFFORT_WHATSAPP: "low",
  AGENTE_ORCAMENTO_WEB_S: 60,
  AGENTE_ORCAMENTO_WHATSAPP_S: 100,
  AGENTE_MAX_CHAMADAS: 6,
  SESSAO_OCIOSA_HORAS: 6,
});

/**
 * O maior orçamento de turno aceito, em segundos. A varredura de órfãos (servicos/turnos.js) fecha
 * como FALHOU/REINICIO todo EM_ANDAMENTO com mais de ORFAO_APOS_MIN minutos — a cada minuto, não só
 * no boot. Um turno vivo precisa terminar antes disso, com um minuto de folga para a ferramenta que
 * começou no limite do prazo e para o fechamento; um orçamento maior faria a varredura matar turno
 * vivo (e o fim dele chegaria tarde, como AGENTE_TURNO_JA_FECHADO).
 */
export const ORCAMENTO_MAX_S = ORFAO_APOS_MIN * 60 - 60;

function numeroPositivo(env, nome, problemas, { inteiro = false, maximo = Infinity, porQue = "" } = {}) {
  const cru = env[nome];
  if (cru === undefined || String(cru).trim() === "") return PADROES_AGENTE[nome];
  const n = Number(cru);
  if (!Number.isFinite(n) || n <= 0 || (inteiro && !Number.isInteger(n))) {
    problemas.invalidas.push(`${nome} (${inteiro ? "inteiro" : "número"} maior que zero)`);
    return PADROES_AGENTE[nome];
  }
  if (n > maximo) {
    problemas.invalidas.push(`${nome} (no máximo ${maximo}${porQue ? `: ${porQue}` : ""})`);
    return PADROES_AGENTE[nome];
  }
  return n;
}

const ORCAMENTO = { maximo: ORCAMENTO_MAX_S, porQue: "acima disso a recuperação de órfãos fecharia um turno vivo" };

function effortDe(env, nome, problemas) {
  const cru = String(env[nome] ?? "").trim();
  if (!cru) return PADROES_AGENTE[nome];
  if (!EFFORTS.includes(cru)) {
    problemas.invalidas.push(`${nome} (use ${EFFORTS.join(", ")})`);
    return PADROES_AGENTE[nome];
  }
  return cru;
}

/**
 * A parte do agente. Só pesa quando AGENTE_HABILITADO está ligado: sem ela o servidor sobe como
 * antes, e POST /api/agente/chat responde 503 AGENTE_DESLIGADO (a tela cai em "Salvar como nota").
 *
 * AGENTE_MODELO_FALSO=1 troca a API da Anthropic por um modelo de roteiro (agente/cliente.js), para
 * ver a tela e o WhatsApp funcionando sem chave. É RECUSADO com NODE_ENV=production: um deploy que
 * herdasse a flag responderia "eco: …" ao Carlos em vez de agir — erro que só se vê usando.
 */
function configDoAgente(env, problemas) {
  const habilitado = flagLigada(env.AGENTE_HABILITADO);
  const modeloFalso = flagLigada(env.AGENTE_MODELO_FALSO);
  if (modeloFalso && String(env.NODE_ENV ?? "").trim() === "production") {
    problemas.invalidas.push("AGENTE_MODELO_FALSO (proibido com NODE_ENV=production)");
  }
  // A chave só é obrigatória quando alguém vai usá-la: o agente ligado com o modelo de verdade.
  if (habilitado && !modeloFalso && !env.ANTHROPIC_API_KEY) problemas.faltando.push("ANTHROPIC_API_KEY");
  const modelo = String(env.AGENTE_MODELO ?? "").trim() || PADROES_AGENTE.AGENTE_MODELO;
  return Object.freeze({
    habilitado,
    modeloFalso,
    apiKey: env.ANTHROPIC_API_KEY || null,
    modelo,
    effort: Object.freeze({
      web: effortDe(env, "AGENTE_EFFORT_WEB", problemas),
      whatsapp: effortDe(env, "AGENTE_EFFORT_WHATSAPP", problemas),
    }),
    orcamentoMs: Object.freeze({
      web: numeroPositivo(env, "AGENTE_ORCAMENTO_WEB_S", problemas, ORCAMENTO) * 1000,
      whatsapp: numeroPositivo(env, "AGENTE_ORCAMENTO_WHATSAPP_S", problemas, ORCAMENTO) * 1000,
    }),
    maxChamadas: numeroPositivo(env, "AGENTE_MAX_CHAMADAS", problemas, { inteiro: true }),
    sessaoOciosaHoras: numeroPositivo(env, "SESSAO_OCIOSA_HORAS", problemas),
  });
}

// ─── A3 · o WhatsApp (webhook da Les Chats) ───

/**
 * wa_id do WhatsApp: o número com DDI, só dígitos (E.164 sem o "+"), como a Les Chats manda. As duas
 * grafias do celular brasileiro (com e sem o nono dígito) passam aqui e valem como o mesmo número na
 * allowlist (integracoes/leschats.mesmoWaId).
 */
const WA_ID = /^\d{8,15}$/;
/** Nome de template da Meta: minúsculas, dígitos e "_" (o `hello_world` do número de teste). */
const NOME_TEMPLATE = /^[a-z0-9_]{1,512}$/;

/** O timeout do POST da Les Chats para o webhook (ajuste do contrato, plano §0). */
export const LESCHATS_TIMEOUT_S = 120;
/**
 * O maior orçamento de turno do WhatsApp com o webhook ligado: o timeout da Les Chats menos uma folga
 * para a fila do canal, o fim do turno e a resposta voltarem. Acima disso, todo turno longo estoura o
 * POST: ela retenta, a retentativa recebe handoff BOT_FAILURE (ticket), e o turno original termina e
 * escreve no banco sem o Carlos ver a resposta.
 */
export const ORCAMENTO_WHATSAPP_MAX_S = LESCHATS_TIMEOUT_S - 10;

const segredoUtilizavel = (s) => Boolean(s) && !/\s/.test(s) && s.length >= 32;

/**
 * A parte do WhatsApp. Só pesa quando WHATSAPP_HABILITADO está ligado: sem ela o servidor sobe como
 * antes. Desligado, POST /api/agente/whatsapp responde {handoff: NO_BOT} a quem prova ser a Les Chats
 * (o segredo, se estiver no env, continua valendo para isso) — a conversa vira ticket na hora — e,
 * sem segredo, 503 (a Les Chats conta falha; ticket só depois da terceira, contrato §6.1).
 *
 * Com ela, o segredo e o dono passam a ser obrigatórios — um webhook ligado sem segredo recusaria
 * tudo com 403 mudo, e sem o dono não há allowlist. O segredo é comparado BYTE A BYTE com o que a Les
 * Chats usa para assinar: um espaço ou uma quebra de linha colados no Railway virariam um 403 em toda
 * mensagem, com cara de "segredo errado". Por isso é recusado aqui, pelo nome, e não aparado em
 * silêncio (aparar só deste lado também não bateria, se o espaço estiver do lado de lá).
 *
 * AGENTE_HABILITADO desligado com o WhatsApp ligado NÃO é erro de config: desligar o agente às pressas
 * (custo, incidente) não pode derrubar o servidor inteiro. O webhook responde com um texto fixo.
 */
function configDoWhatsapp(env, problemas) {
  const habilitado = flagLigada(env.WHATSAPP_HABILITADO);
  const segredo = env.LESCHATS_SEGREDO ? String(env.LESCHATS_SEGREDO) : null;
  const donoWaId = String(env.FIELDS_DONO_WA_ID ?? "").trim() || null;
  const template = String(env.LESCHATS_TEMPLATE_JANELA_FECHADA ?? "").trim() || null;
  if (habilitado) {
    if (!segredo) problemas.faltando.push("LESCHATS_SEGREDO");
    else if (/\s/.test(segredo)) problemas.invalidas.push("LESCHATS_SEGREDO (tem espaço ou quebra de linha: cole sem eles, nos dois lados)");
    else if (segredo.length < 32) problemas.curtas.push("LESCHATS_SEGREDO");
    if (!donoWaId) problemas.faltando.push("FIELDS_DONO_WA_ID");
    else if (!WA_ID.test(donoWaId)) problemas.invalidas.push("FIELDS_DONO_WA_ID (só dígitos, com DDI e DDD: 5511…)");
  }
  if (template && !NOME_TEMPLATE.test(template)) {
    problemas.invalidas.push("LESCHATS_TEMPLATE_JANELA_FECHADA (nome de template da Meta: minúsculas, dígitos e _)");
  }
  // Desligado, o segredo só é guardado se estiver bom: um torto não pode impedir o servidor de subir
  // com o webhook desligado — e sem ele a rota cai no 503 de sempre.
  return Object.freeze({
    habilitado, segredo: habilitado || segredoUtilizavel(segredo) ? segredo : null, donoWaId, templateJanelaFechada: template,
  });
}

// ─── Pat · o bot de restaurantes e festas ───

export const PADROES_PAT = Object.freeze({ PAT_EFFORT: "low", PAT_LIMITE_DIARIO: 60 });

/**
 * A Pat, com liga/desliga e segredo próprios: desligá-la não toca no assistente do Fields, nem o
 * contrário. Usa a mesma ANTHROPIC_API_KEY e, sem PAT_MODELO, o mesmo modelo.
 *
 * PAT_LIMITE_DIARIO é o teto de mensagens por pessoa em 24 h: ela fala com o público, e cada mensagem
 * custa um turno do modelo. PAT_URL_PUBLICA é o endereço do front (para o link pessoal do cliente);
 * sem ela a Pat diz que o link não está disponível.
 */
function configDaPat(env, problemas, agente) {
  const habilitado = flagLigada(env.PAT_HABILITADO);
  const segredo = env.PAT_LESCHATS_SEGREDO ? String(env.PAT_LESCHATS_SEGREDO) : null;
  if (habilitado) {
    if (!segredo) problemas.faltando.push("PAT_LESCHATS_SEGREDO");
    else if (/\s/.test(segredo)) problemas.invalidas.push("PAT_LESCHATS_SEGREDO (tem espaço ou quebra de linha: cole sem eles, nos dois lados)");
    else if (segredo.length < 32) problemas.curtas.push("PAT_LESCHATS_SEGREDO");
    if (!agente.modeloFalso && !agente.apiKey && !problemas.faltando.includes("ANTHROPIC_API_KEY")) {
      problemas.faltando.push("ANTHROPIC_API_KEY");
    }
  }
  const effort = String(env.PAT_EFFORT ?? "").trim() || PADROES_PAT.PAT_EFFORT;
  if (!EFFORTS.includes(effort)) problemas.invalidas.push(`PAT_EFFORT (use ${EFFORTS.join(", ")})`);
  const limiteDiario = Number(String(env.PAT_LIMITE_DIARIO ?? "").trim() || PADROES_PAT.PAT_LIMITE_DIARIO);
  if (!Number.isInteger(limiteDiario) || limiteDiario <= 0) problemas.invalidas.push("PAT_LIMITE_DIARIO (inteiro maior que zero)");
  const urlPublica = String(env.PAT_URL_PUBLICA ?? "").trim().replace(/\/+$/, "") || null;
  if (urlPublica && !/^https?:\/\/[^\s/]+$/.test(urlPublica)) {
    problemas.invalidas.push("PAT_URL_PUBLICA (só o endereço do front: https://exemplo.com)");
  }
  return Object.freeze({
    habilitado,
    segredo: habilitado || segredoUtilizavel(segredo) ? segredo : null,
    modeloFalso: agente.modeloFalso,
    apiKey: agente.apiKey,
    modelo: String(env.PAT_MODELO ?? "").trim() || agente.modelo,
    effort,
    orcamentoMs: 100_000,
    maxChamadas: 6,
    limiteDiario,
    urlPublica,
  });
}

// ─── Papa-léguas · o bot de corrida ───

export const PADROES_PAPA = Object.freeze({ PAPA_EFFORT: "low", PAPA_LIMITE_DIARIO: 60 });

/**
 * O Papa-léguas, também com liga/desliga e segredo próprios. O segredo não pode ser o de outro bot: a
 * assinatura é o que diz de qual bot a mensagem é, e um vazado não pode abrir os outros.
 */
function configDoPapa(env, problemas, agente) {
  const habilitado = flagLigada(env.PAPA_HABILITADO);
  const segredo = env.PAPA_LESCHATS_SEGREDO ? String(env.PAPA_LESCHATS_SEGREDO) : null;
  if (habilitado) {
    if (!segredo) problemas.faltando.push("PAPA_LESCHATS_SEGREDO");
    else if (/\s/.test(segredo)) problemas.invalidas.push("PAPA_LESCHATS_SEGREDO (tem espaço ou quebra de linha: cole sem eles, nos dois lados)");
    else if (segredo.length < 32) problemas.curtas.push("PAPA_LESCHATS_SEGREDO");
    else if ([env.LESCHATS_SEGREDO, env.PAT_LESCHATS_SEGREDO].includes(segredo)) {
      problemas.invalidas.push("PAPA_LESCHATS_SEGREDO (é igual ao de outro bot: gere um só para este)");
    }
    if (!agente.modeloFalso && !agente.apiKey && !problemas.faltando.includes("ANTHROPIC_API_KEY")) {
      problemas.faltando.push("ANTHROPIC_API_KEY");
    }
  }
  const effort = String(env.PAPA_EFFORT ?? "").trim() || PADROES_PAPA.PAPA_EFFORT;
  if (!EFFORTS.includes(effort)) problemas.invalidas.push(`PAPA_EFFORT (use ${EFFORTS.join(", ")})`);
  const limiteDiario = Number(String(env.PAPA_LIMITE_DIARIO ?? "").trim() || PADROES_PAPA.PAPA_LIMITE_DIARIO);
  if (!Number.isInteger(limiteDiario) || limiteDiario <= 0) problemas.invalidas.push("PAPA_LIMITE_DIARIO (inteiro maior que zero)");
  return Object.freeze({
    habilitado,
    segredo: habilitado || segredoUtilizavel(segredo) ? segredo : null,
    modeloFalso: agente.modeloFalso,
    apiKey: agente.apiKey,
    modelo: String(env.PAPA_MODELO ?? "").trim() || agente.modelo,
    effort,
    orcamentoMs: 100_000,
    maxChamadas: 8,
    limiteDiario,
  });
}

// ─── Sushi-sensei · o bot de japonês ───

export const PADROES_SUSHI = Object.freeze({ SUSHI_EFFORT: "low", SUSHI_LIMITE_DIARIO: 80, SUSHI_HORA_LICAO: "08:00" });

/**
 * O Sushi-sensei, com liga/desliga e segredo próprios, como a Pat e o Papa-léguas. Ele é o único dos
 * três que escreve sem ser chamado (a lição diária), então ligado exige também:
 *   - LESCHATS_API_URL: para onde vai o envio proativo (o mesmo endereço dos avisos);
 *   - SUSHI_URL_PUBLICA: o endereço https DESTE backend, de onde a Meta busca o PNG do flash card.
 *     Sem ela vale o domínio público do Railway (RAILWAY_PUBLIC_DOMAIN).
 * SUSHI_HORA_LICAO é a hora (de Brasília) da lição de quem não escolheu outra.
 */
function configDoSushi(env, problemas, agente) {
  const habilitado = flagLigada(env.SUSHI_HABILITADO);
  const segredo = env.SUSHI_LESCHATS_SEGREDO ? String(env.SUSHI_LESCHATS_SEGREDO) : null;
  const apiUrl = urlDaApi(String(env.LESCHATS_API_URL ?? "").trim());
  const dominio = String(env.RAILWAY_PUBLIC_DOMAIN ?? "").trim();
  const urlCrua = String(env.SUSHI_URL_PUBLICA ?? "").trim().replace(/\/+$/, "") || (dominio ? `https://${dominio}` : "");
  const urlPublica = /^https:\/\/[^\s/]+$/.test(urlCrua) ? urlCrua : null;
  const horaLicao = String(env.SUSHI_HORA_LICAO ?? "").trim() || PADROES_SUSHI.SUSHI_HORA_LICAO;
  if (habilitado) {
    if (!segredo) problemas.faltando.push("SUSHI_LESCHATS_SEGREDO");
    else if (/\s/.test(segredo)) problemas.invalidas.push("SUSHI_LESCHATS_SEGREDO (tem espaço ou quebra de linha: cole sem eles, nos dois lados)");
    else if (segredo.length < 32) problemas.curtas.push("SUSHI_LESCHATS_SEGREDO");
    else if ([env.LESCHATS_SEGREDO, env.PAT_LESCHATS_SEGREDO, env.PAPA_LESCHATS_SEGREDO].includes(segredo)) {
      problemas.invalidas.push("SUSHI_LESCHATS_SEGREDO (é igual ao de outro bot: gere um só para este)");
    }
    if (!agente.modeloFalso && !agente.apiKey && !problemas.faltando.includes("ANTHROPIC_API_KEY")) {
      problemas.faltando.push("ANTHROPIC_API_KEY");
    }
    if (!String(env.LESCHATS_API_URL ?? "").trim()) {
      if (!problemas.faltando.includes("LESCHATS_API_URL")) problemas.faltando.push("LESCHATS_API_URL");
    } else if (!apiUrl && !problemas.invalidas.some((x) => x.startsWith("LESCHATS_API_URL"))) {
      problemas.invalidas.push("LESCHATS_API_URL (https://…)");
    }
    if (!urlCrua) problemas.faltando.push("SUSHI_URL_PUBLICA");
    else if (!urlPublica) problemas.invalidas.push("SUSHI_URL_PUBLICA (só o endereço deste backend: https://exemplo.com)");
  }
  const effort = String(env.SUSHI_EFFORT ?? "").trim() || PADROES_SUSHI.SUSHI_EFFORT;
  if (!EFFORTS.includes(effort)) problemas.invalidas.push(`SUSHI_EFFORT (use ${EFFORTS.join(", ")})`);
  const limiteDiario = Number(String(env.SUSHI_LIMITE_DIARIO ?? "").trim() || PADROES_SUSHI.SUSHI_LIMITE_DIARIO);
  if (!Number.isInteger(limiteDiario) || limiteDiario <= 0) problemas.invalidas.push("SUSHI_LIMITE_DIARIO (inteiro maior que zero)");
  if (!HHMM.test(horaLicao)) problemas.invalidas.push("SUSHI_HORA_LICAO (HH:MM)");
  return Object.freeze({
    habilitado,
    segredo: habilitado || segredoUtilizavel(segredo) ? segredo : null,
    modeloFalso: agente.modeloFalso,
    apiKey: agente.apiKey,
    modelo: String(env.SUSHI_MODELO ?? "").trim() || agente.modelo,
    effort,
    orcamentoMs: 100_000,
    maxChamadas: 6,
    limiteDiario,
    horaLicao,
    apiUrl,
    urlPublica,
  });
}

// ─── Fase 2 · os avisos ───

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const IDIOMA = /^[a-z]{2,3}(_[A-Z]{2})?$/;

function urlDaApi(cru) {
  try {
    const u = new URL(cru);
    const local = u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname);
    return u.protocol === "https:" || local ? u.origin : null;
  } catch { return null; }
}

/**
 * Os avisos no WhatsApp. Só pesam com AVISOS_HABILITADO — e aí exigem o WhatsApp ligado: é o segredo e
 * a conversa dele que o envio usa. Sem template, o que cai fora da janela de 24 h espera o Carlos
 * escrever.
 */
function configDosAvisos(env, whatsapp, problemas) {
  const habilitado = flagLigada(env.AVISOS_HABILITADO);
  const cru = String(env.LESCHATS_API_URL ?? "").trim();
  const nome = String(env.LESCHATS_TEMPLATE_AVISO ?? "").trim();
  const idioma = String(env.LESCHATS_TEMPLATE_AVISO_IDIOMA ?? "").trim() || "pt_BR";
  const horaDoResumo = String(env.RESUMO_MANHA_HORA ?? "").trim() || null;
  const apiUrl = urlDaApi(cru);
  if (habilitado) {
    if (!whatsapp.habilitado) problemas.invalidas.push("AVISOS_HABILITADO (exige WHATSAPP_HABILITADO)");
    if (!cru) problemas.faltando.push("LESCHATS_API_URL");
    else if (!apiUrl) problemas.invalidas.push("LESCHATS_API_URL (https://…)");
    if (nome && !NOME_TEMPLATE.test(nome)) problemas.invalidas.push("LESCHATS_TEMPLATE_AVISO (nome de template da Meta: minúsculas, dígitos e _)");
    if (!IDIOMA.test(idioma)) problemas.invalidas.push("LESCHATS_TEMPLATE_AVISO_IDIOMA (ex.: pt_BR)");
    if (horaDoResumo && !HHMM.test(horaDoResumo)) problemas.invalidas.push("RESUMO_MANHA_HORA (HH:MM)");
  }
  return Object.freeze({ habilitado, apiUrl, template: nome ? Object.freeze({ nome, idioma }) : null, horaDoResumo });
}

export function carregarConfig(env = process.env) {
  const problemas = { faltando: [], curtas: [], invalidas: [] };
  for (const nome of OBRIGATORIAS) if (!env[nome]) problemas.faltando.push(nome);
  for (const nome of MINIMO_32) if (env[nome] && env[nome].length < 32) problemas.curtas.push(nome);
  if (env.FIELDS_SENHA_HASH && !formatoHashValido(env.FIELDS_SENHA_HASH)) {
    problemas.invalidas.push("FIELDS_SENHA_HASH (gere com: node scripts/hash-senha.mjs)");
  }
  const agente = configDoAgente(env, problemas);
  const whatsapp = configDoWhatsapp(env, problemas);
  const pat = configDaPat(env, problemas, agente);
  const papa = configDoPapa(env, problemas, agente);
  const sushi = configDoSushi(env, problemas, agente);
  const avisos = configDosAvisos(env, whatsapp, problemas);
  if (whatsapp.habilitado && agente.orcamentoMs.whatsapp > ORCAMENTO_WHATSAPP_MAX_S * 1000) {
    problemas.invalidas.push(
      `AGENTE_ORCAMENTO_WHATSAPP_S (no máximo ${ORCAMENTO_WHATSAPP_MAX_S} com WHATSAPP_HABILITADO: ` +
      `acima disso o POST da Les Chats (${LESCHATS_TIMEOUT_S} s) corta antes da resposta)`
    );
  }
  if (problemas.faltando.length || problemas.curtas.length || problemas.invalidas.length) {
    throw new ErroConfig(problemas);
  }

  return Object.freeze({
    porta: Number(env.PORT) || 3001,
    databaseUrl: env.DATABASE_URL,
    // "false" desliga o SSL (Postgres local). O padrão é o de sempre: SSL sem verificar o
    // certificado, que é o que o Postgres do Railway aceita.
    databaseSsl: env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: false },
    senhaHash: env.FIELDS_SENHA_HASH,
    segredoSessao: env.FIELDS_SEGREDO_SESSAO,
    apiToken: env.FIELDS_API_TOKEN,
    agente,
    whatsapp,
    pat,
    papa,
    sushi,
    avisos,
  });
}

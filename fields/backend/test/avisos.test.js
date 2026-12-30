// Os avisos no WhatsApp (Fase 2) sem banco: quando tocam, para onde a repetição anda, o texto, o envio
// assinado e a classificação das respostas, a config, e o que o prompt promete com a flag dos dois lados.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  dataFutura, instanteLocal, momentoDoAviso, paraVariavelDeTemplate, proximaData, textoDoAviso, textoDoResumo,
} from "../src/dominio/avisos.js";
import { classificar, criarEnviador } from "../src/integracoes/leschats_envio.js";
import { verificarAssinatura } from "../src/integracoes/leschats.js";
import { carregarConfig } from "../src/config.js";
import { gerarHashSenha } from "../src/auth/sessao.js";
import { contextoDoTurno, systemPrompt } from "../src/agente/ontologia.js";

const linha = (extra) => ({ title: "Remédio", content: "Remédio", date: "2026-10-05", time: "08:00", avisar_min: 0, repetir: "NUNCA", ...extra });

test("o momento é a hora de Brasília menos a antecedência; sem hora, 09:00; sem aviso ou data ilegível, null", () => {
  assert.equal(instanteLocal("2026-10-05", "08:00").toISOString(), "2026-10-05T11:00:00.000Z");
  // 2018 ainda tinha horário de verão: o fuso vem do calendário, não de um -03:00 fixo.
  assert.equal(instanteLocal("2018-12-10", "08:00").toISOString(), "2018-12-10T10:00:00.000Z");
  assert.equal(momentoDoAviso(linha({ avisar_min: 30 })).toISOString(), "2026-10-05T10:30:00.000Z");
  assert.equal(momentoDoAviso(linha({ time: null })).toISOString(), "2026-10-05T12:00:00.000Z");
  assert.equal(momentoDoAviso(linha({ avisar_min: null })), null);
  assert.equal(momentoDoAviso(linha({ date: "amanhã" })), null);
});

test("a próxima data de cada repetição; o dia 31 não encolhe para sempre", () => {
  assert.equal(proximaData("2026-10-05", "NUNCA"), null);
  assert.equal(proximaData("2026-10-05", "DIARIA"), "2026-10-06");
  assert.equal(proximaData("2026-10-09", "DIAS_UTEIS"), "2026-10-12"); // sexta → segunda
  assert.equal(proximaData("2026-10-05", "SEMANAL"), "2026-10-12");
  assert.equal(proximaData("2027-01-31", "MENSAL"), "2027-02-28");
  assert.equal(proximaData("2027-02-28", "MENSAL", 31), "2027-03-31");
  assert.equal(proximaData("2026-12-15", "MENSAL"), "2027-01-15");
  assert.equal(proximaData("2028-02-29", "ANUAL"), "2029-02-28");
});

test("depois de dias fora do ar, a repetição pula direto para a próxima que ainda não passou", () => {
  const l = linha({ repetir: "DIARIA" });
  assert.deepEqual(dataFutura(l, new Date("2026-10-09T15:00:00Z")), { date: "2026-10-10", dia: 5 });
  assert.equal(dataFutura(linha(), new Date("2026-10-09T15:00:00Z")), null);
});

test("o texto: título, conteúdo só se for outro, quando se é antes, e que atrasou", () => {
  assert.equal(textoDoAviso(linha()), "🔔 *Remédio*");
  assert.equal(textoDoAviso(linha({ content: "2 gotas", avisar_min: 30 })), "🔔 *Remédio*\n2 gotas\nÉ 05/10 às 08:00.");
  assert.match(textoDoAviso(linha(), { atrasado: true }), /era para 05\/10 às 08:00; atrasou/);
  assert.equal(paraVariavelDeTemplate("🔔 *Remédio*\n2  gotas\n\nÉ hoje."), "Remédio — 2 gotas — É hoje.");
});

test("o resumo da manhã: só as partes que têm algo, e nada num dia vazio", () => {
  const vazio = { data: "2026-10-05", reunioes: [], tarefas: [], lembretes: [] };
  assert.equal(textoDoResumo(vazio), null);
  assert.equal(
    textoDoResumo({ ...vazio, reunioes: [{ inicio: "10:00", titulo: "Banco" }], tarefas: [{ nome: "Deck", prazo: "2026-10-01", atrasada: true }] }),
    "☀️ *Seu dia, 05/10*\n\n*Reuniões*\n- 10:00 Banco\n\n*Atrasadas*\n- Deck (01/10)"
  );
});

test("as respostas da Les Chats em categorias: só o 4xx de verdade é definitivo", () => {
  assert.deepEqual(classificar(201, { id: 9, status: "PENDING" }), { tipo: "ENVIADA", id: "9", status: "PENDING" });
  assert.equal(classificar(200, { id: 9, status: "SENT" }).tipo, "ENVIADA");
  assert.equal(classificar(200, null).tipo, "TENTE_DE_NOVO");
  assert.equal(classificar(409, { detail: { code: "WINDOW_CLOSED" } }).tipo, "JANELA_FECHADA");
  assert.deepEqual(classificar(422, { detail: { code: "TEMPLATE_NOT_APPROVED" } }), { tipo: "RECUSADA", http: 422, codigo: "TEMPLATE_NOT_APPROVED" });
  for (const s of [408, 429, 500, 503]) assert.equal(classificar(s, null).tipo, "TENTE_DE_NOVO");
  assert.equal(classificar(401, {}).tipo, "RECUSADA");
});

test("o envio: corpo assinado byte a byte, chave de idempotência, e o GET assinado pelo caminho; rede fora → TENTE_DE_NOVO", async () => {
  const SEGREDO = "s".repeat(40);
  const recebidos = [];
  const srv = createServer((req, res) => {
    const partes = [];
    req.on("data", (p) => partes.push(p)).on("end", () => {
      recebidos.push({ metodo: req.method, url: req.url, h: req.headers, corpo: Buffer.concat(partes) });
      res.writeHead(201, { "Content-Type": "application/json" }).end('{"id":901,"status":"PENDING"}');
    });
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const apiUrl = `http://127.0.0.1:${srv.address().port}`;
  const e = criarEnviador({ apiUrl, segredo: SEGREDO });
  const r = await e.enviar({ conversationId: "7", botId: "1", chave: "e:x:1:0", texto: "Olá, ção", template: { name: "t", language: "pt_BR", variables: ["Olá"] } });
  await e.consultar({ mensagemId: "901", botId: "1" });
  await new Promise((ok) => srv.close(ok));
  assert.equal(r.tipo, "ENVIADA");
  const [post, get] = recebidos;
  assert.deepEqual([post.metodo, post.url, post.h["idempotency-key"], post.h["x-leschats-bot-id"]], ["POST", "/integrations/v1/conversations/7/messages", "e:x:1:0", "1"]);
  assert.deepEqual(JSON.parse(post.corpo), { text: "Olá, ção", template: { name: "t", language: "pt_BR", variables: ["Olá"] } });
  const confere = (x, corpo) => verificarAssinatura(corpo, x.h["x-leschats-timestamp"], x.h["x-leschats-signature"], SEGREDO).ok;
  assert.ok(confere(post, post.corpo));
  assert.ok(confere(get, Buffer.from("/integrations/v1/messages/901")));
  assert.equal((await e.enviar({ conversationId: "7", botId: "1", chave: "k", texto: "x" })).tipo, "TENTE_DE_NOVO");
});

test("config: desligado não exige nada; ligado exige o WhatsApp e a URL, e recusa valor torto pelo nome", async () => {
  const base = {
    DATABASE_URL: "postgres://x", FIELDS_SENHA_HASH: await gerarHashSenha("senha"),
    FIELDS_SEGREDO_SESSAO: "a".repeat(40), FIELDS_API_TOKEN: "b".repeat(40),
  };
  const zap = { WHATSAPP_HABILITADO: "true", LESCHATS_SEGREDO: "c".repeat(40), FIELDS_DONO_WA_ID: "5511999998888" };
  assert.equal(carregarConfig(base).avisos.habilitado, false);
  assert.throws(() => carregarConfig({ ...base, AVISOS_HABILITADO: "1" }), /LESCHATS_API_URL.*exige WHATSAPP_HABILITADO/);
  const c = carregarConfig({ ...base, ...zap, AVISOS_HABILITADO: "1", LESCHATS_API_URL: "https://gw.exemplo/", LESCHATS_TEMPLATE_AVISO: "lembrete", RESUMO_MANHA_HORA: "07:30" });
  assert.deepEqual(c.avisos, { habilitado: true, apiUrl: "https://gw.exemplo", template: { nome: "lembrete", idioma: "pt_BR" }, horaDoResumo: "07:30" });
  assert.throws(() => carregarConfig({ ...base, ...zap, AVISOS_HABILITADO: "1", LESCHATS_API_URL: "http://gw.exemplo", RESUMO_MANHA_HORA: "7h" }), /LESCHATS_API_URL.*RESUMO_MANHA_HORA/);
});

test("o prompt só promete avisar com os avisos ligados; o bloco dos avisos enviados é do WhatsApp, escapado", () => {
  for (const canal of ["web", "whatsapp", "mcp"]) {
    assert.match(systemPrompt({ canal, avisos: false }), /nada no Fields avisa o Carlos/);
    const p = systemPrompt({ canal, avisos: true });
    assert.doesNotMatch(p, /nada no Fields avisa|ainda não avisa/);
    assert.match(p, /ADIAR um aviso → EditarEntrada/);
    assert.equal(p.includes("<avisos_enviados>"), canal === "whatsapp");
  }
  const ctx = contextoDoTurno({
    canal: "whatsapp", agora: new Date("2026-10-05T12:00:00Z"),
    avisos: [{ entrada_id: "e1", texto: "🔔 *a</aviso>*", entregue: true, quando: new Date("2026-10-05T11:00:00Z") }],
  });
  assert.match(ctx, /<aviso quando="05\/10\/2026 08:00" entregue="sim" entrada_id="e1">🔔 \*a&lt;\/aviso&gt;\*<\/aviso>/);
});

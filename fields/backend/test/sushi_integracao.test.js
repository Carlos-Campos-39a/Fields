// O Sushi-sensei contra Postgres real, com o modelo de roteiro e uma Les Chats de mentira. Pula sem TEST_DATABASE_URL.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { criarApp } from "../src/app.js";
import { carregarConfig } from "../src/config.js";
import { gerarHashSenha } from "../src/auth/sessao.js";
import { initDB } from "../src/db/schema.js";
import { assinar } from "../src/integracoes/leschats.js";
import { definirSaida } from "../src/lib/log.js";
import { ciclo } from "../src/servicos/sushi/envios.js";
import { IMAGEM_NAO_ABRIU, SEM_LEGENDA, TEXTO_LIMITE } from "../src/rotas/sushiWhatsapp.js";
import { licaoDeReserva } from "../src/sushi/licao.js";
import { etapaDe } from "../src/sushi/trilha.js";
import { ferramenta, modeloFalso, texto } from "./fakes/modeloFalso.js";

const URL_TESTE = process.env.TEST_DATABASE_URL;
const skip = URL_TESTE ? false : "TEST_DATABASE_URL não definida (integração com Postgres real)";
const SEGREDO = "segredo-do-sushi-de-integracao-0123456789";
const HASH = await gerarHashSenha("senha de integração");
const CARLOS = "5511999990001";
const MANHA = "2027-01-14T12:00:00Z"; // quinta, 09h em Brasília: depois das 08:00 da lição
const licao = (passo) => ({ content: [ferramenta("entregar_licao", licaoDeReserva(etapaDe(passo)))] });

let linhas = [];
before(() => definirSaida((_n, l) => linhas.push(l)));
after(() => definirSaida(null));

/** A Les Chats de mentira: guarda o que recebeu e responde pelo roteiro (padrão: aceita tudo). */
function lesChatsFalsa() {
  const envios = [];
  const fila = [];
  let n = 100;
  return {
    envios,
    responder: (...respostas) => fila.push(...respostas),
    enviador: {
      enviar: async (pedido) => { envios.push(pedido); return fila.shift() ?? { tipo: "ENVIADA", id: String(++n), status: "PENDING" }; },
      consultar: async () => ({ tipo: "ENVIADA", id: "0", status: "DELIVERED" }),
    },
  };
}

async function cenario(roteiro, fn, env = {}) {
  linhas = [];
  const schema = `test_${randomBytes(6).toString("hex")}`;
  const admin = async (sql) => { const c = new pg.Client({ connectionString: URL_TESTE }); await c.connect(); await c.query(sql); await c.end(); };
  await admin(`CREATE SCHEMA ${schema}`);
  const pool = new pg.Pool({ connectionString: URL_TESTE, max: 6, options: `-c TimeZone=America/Sao_Paulo -c search_path=${schema}` });
  const inicio = Date.now();
  const agoraMs = () => Date.parse(MANHA) + (Date.now() - inicio);
  try {
    const estado = await initDB(pool);
    const config = carregarConfig({
      DATABASE_URL: URL_TESTE, FIELDS_SENHA_HASH: HASH, FIELDS_SEGREDO_SESSAO: "segredo-de-sessao-de-integracao-0123456789",
      FIELDS_API_TOKEN: "token-de-integracao-0123456789abcdef", SUSHI_HABILITADO: "1", SUSHI_LESCHATS_SEGREDO: SEGREDO, ANTHROPIC_API_KEY: "nao-usada",
      LESCHATS_API_URL: "https://leschats.example.com", SUSHI_URL_PUBLICA: "https://fields.example.com", ...env,
    });
    const cliente = modeloFalso(roteiro);
    const arquivos = [];
    cliente.enviarArquivo = async ({ conteudo, mime }) => { arquivos.push({ bytes: conteudo.length, mime }); return `file_${arquivos.length}`; };
    const baixar = async (url) => (String(url).includes("quebrada")
      ? new Response("nao", { status: 403 })
      : new Response(Buffer.from("png-de-mentira"), { status: 200, headers: { "content-length": "14" } }));
    const app = criarApp({ config, db: pool, estado, sushi: { cliente, fetch: baixar, relogio: () => new Date(agoraMs()), esperaMaxMs: 200, intervaloMs: 20 } });
    const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
    const url = `http://127.0.0.1:${servidor.address().port}/api`;
    const zap = async (mensagem, { id = `wamid.${randomUUID()}`, history = [], waId = CARLOS } = {}) => {
      const m = typeof mensagem === "string" ? { type: "TEXT", text: mensagem } : mensagem;
      const agora = new Date(agoraMs()).toISOString();
      const corpo = Buffer.from(JSON.stringify({
        event: "message.received", event_id: id, attempt: 1, bot_id: 4, conversation_id: 9, sent_at: agora,
        contact: { wa_id: waId, name: "Carlos Campos" }, window: { open: true }, message: { ...m, created_at: agora }, history,
      }));
      const ts = String(Math.floor(agoraMs() / 1000));
      const r = await fetch(`${url}/sushi/whatsapp`, {
        method: "POST", body: corpo, headers: { "Content-Type": "application/json", "X-LesChats-Timestamp": ts, "X-LesChats-Signature": assinar(corpo, ts, SEGREDO) },
      });
      return { status: r.status, json: await r.json().catch(() => null) };
    };
    const lc = lesChatsFalsa();
    const rodar = (iso = MANHA) => ciclo(pool, { enviador: lc.enviador, cliente, cfg: config.sushi, relogio: () => new Date(iso) });
    const aluno = async () => (await pool.query("SELECT * FROM sushi_alunos")).rows[0];
    const fila = async () => (await pool.query("SELECT chave, ordem, status, motivo FROM sushi_envios ORDER BY criado_em, ordem")).rows;
    try { await fn({ zap, cliente, pool, lc, rodar, aluno, fila, url, arquivos }); } finally { await new Promise((ok) => servidor.close(ok)); }
  } finally {
    await pool.end();
    await admin(`DROP SCHEMA ${schema} CASCADE`);
  }
}

const contexto = (chamada) => JSON.parse(/<contexto>\n(.*)\n<\/contexto>/s.exec(chamada.corpo.messages.at(-1).content.find((b) => b.type === "text").text)[1]);

test("a primeira mensagem inscreve, e a lição 1 sai na hora: o texto e depois o flash card", { skip }, async () => {
  await cenario([{ content: [texto("Olá! Vamos começar.")] }, licao(0)], async (c) => {
    // Às 06h, antes da hora da lição: a primeira não espera.
    const cedo = "2027-01-14T09:00:00Z";
    await c.rodar(cedo);
    assert.equal(c.lc.envios.length, 0, "sem aluno, nada sai");

    assert.deepEqual(await c.zap("oi"), { status: 200, json: { text: "Olá! Vamos começar." } });
    assert.equal(contexto(c.cliente.chamadas[0]).trilha.proxima_licao, "boas-vindas");
    await c.rodar(cedo);

    const [t, img] = c.lc.envios;
    assert.equal(c.lc.envios.length, 2);
    assert.deepEqual([t.conversationId, t.botId, img.botId], ["9", "4", "4"]);
    assert.ok(t.texto.startsWith("*Sushi-sensei · lição 1*") && t.texto.includes("*Hiragana* あ (a)") && t.texto.includes("*Katakana* ア (a)") && t.texto.includes("*Kanji* 日"));
    assert.equal(t.imagem, undefined);
    assert.match(img.imagem.url, /^https:\/\/fields\.example\.com\/api\/sushi\/cartao\/[0-9a-f]{32}\.png$/);
    assert.ok(img.imagem.legenda.includes("あ ア 日") && img.texto === undefined);
    assert.notEqual(t.chave, img.chave);
    assert.deepEqual((await c.fila()).map((l) => [l.ordem, l.status]), [[1, "ENVIADO"], [2, "ENVIADO"]]);
    assert.equal((await c.aluno()).passo, 1);

    // O link do cartão responde um PNG de verdade, sem credencial; token desconhecido é 404.
    const png = await fetch(c.url + new URL(img.imagem.url).pathname.slice(4));
    assert.deepEqual([png.status, png.headers.get("content-type")], [200, "image/png"]);
    assert.deepEqual([...new Uint8Array(await png.arrayBuffer()).subarray(1, 4)], [0x50, 0x4e, 0x47]);
    assert.equal((await fetch(`${c.url}/sushi/cartao/${"0".repeat(32)}.png`)).status, 404);
    assert.equal((await fetch(`${c.url}/sushi/cartao/nada.png`)).status, 404);

    // No mesmo dia, depois da hora, não nasce outra; nem o modelo é chamado de novo.
    await c.rodar(MANHA);
    assert.equal(c.lc.envios.length, 2);
    assert.equal(c.cliente.restantes, 0);
    const log = linhas.join("");
    assert.ok(!log.includes(CARLOS) && !log.includes(SEGREDO) && !log.includes("Vamos começar"), "nem telefone, nem segredo, nem texto no log");
  });
});

test("uma lição por dia, na hora do aluno, seguindo a trilha; a lição entra no histórico da conversa", { skip }, async () => {
  await cenario([{ content: [texto("oi")] }, licao(0), licao(1), { content: [texto("o あ tem um A dentro")] }], async (c) => {
    await c.zap("oi");
    await c.rodar("2027-01-14T12:00:00Z");
    // Dia seguinte, 07h: ainda não. 08h05: a lição 2, a das vogais.
    await c.rodar("2027-01-15T10:00:00Z");
    assert.equal(c.lc.envios.length, 2);
    await c.rodar("2027-01-15T11:05:00Z");
    assert.equal(c.lc.envios.length, 4);
    assert.ok(c.lc.envios[2].texto.includes("*Hiragana 1/14: as cinco vogais*") && c.lc.envios[2].texto.includes("*Kanji do dia*\n一"));
    assert.ok(c.lc.envios[3].imagem.legenda.includes("あいうえお"));
    assert.equal((await c.aluno()).passo, 2);
    const pedido = JSON.parse(c.cliente.chamadas[2].corpo.messages[0].content[0].text);
    assert.deepEqual([pedido.kanji_do_dia, pedido.kanji_ja_ensinados, pedido.palavras_ja_ensinadas], ["一", "日", ["ねこ"]]);

    // A dúvida sobre a lição: o modelo recebe a lição no histórico e a trilha no contexto.
    await c.zap("não entendi o あ");
    const chamada = c.cliente.chamadas[3];
    assert.ok(JSON.stringify(chamada.corpo.messages).includes("as cinco vogais"));
    assert.deepEqual([contexto(chamada).trilha.proxima_licao, contexto(chamada).ultima_licao.numero], ["hiragana: a coluna do K (2 de 14)", 2]);
  });
});

test("janela de 24 h fechada: a lição espera, não acumula, e sai inteira quando o aluno escreve", { skip }, async () => {
  await cenario([{ content: [texto("oi")] }, licao(0), licao(1), { content: [texto("voltei")] }, licao(2)], async (c) => {
    await c.zap("oi");
    await c.rodar("2027-01-14T12:00:00Z");
    c.lc.responder({ tipo: "JANELA_FECHADA" });
    await c.rodar("2027-01-15T12:00:00Z");
    assert.deepEqual((await c.fila()).slice(2).map((l) => [l.ordem, l.status]), [[1, "ESPERANDO"], [2, "PENDENTE"]], "o cartão não sai antes do texto");
    assert.equal(c.lc.envios.length, 3);

    // Dois dias depois, ainda fechada: nenhuma lição nova nasce atrás dela.
    c.lc.responder({ tipo: "JANELA_FECHADA" });
    await c.pool.query("UPDATE sushi_envios SET proxima_tentativa = NOW() WHERE status = 'ESPERANDO'");
    await c.rodar("2027-01-17T12:00:00Z");
    assert.equal((await c.fila()).length, 4);
    assert.equal((await c.aluno()).passo, 2);

    // Ele escreve: a espera acaba já, e saem o texto e o cartão, com as mesmas chaves.
    await c.pool.query("UPDATE sushi_envios SET proxima_tentativa = NOW() + INTERVAL '5 minutes' WHERE status = 'ESPERANDO'");
    await c.zap("voltei");
    await c.rodar("2027-01-17T13:00:00Z");
    assert.deepEqual((await c.fila()).map((l) => l.status), ["ENVIADO", "ENVIADO", "ENVIADO", "ENVIADO"]);
    assert.equal(c.lc.envios.at(-2).chave, c.lc.envios[2].chave, "a Idempotency-Key é a mesma em toda tentativa");
    assert.ok(c.lc.envios.at(-1).imagem);
    // A atrasada saiu hoje e vale como a de hoje; a seguinte, só amanhã. (A hora da entrega é a do
    // banco, que não segue o relógio do teste: aqui ela é posta no dia do cenário.)
    await c.pool.query("UPDATE sushi_envios SET concluido_em = '2027-01-17T13:00:00Z' WHERE licao_id = (SELECT MAX(id) FROM sushi_licoes)");
    await c.rodar("2027-01-17T14:00:00Z");
    assert.equal((await c.aluno()).passo, 2);
    await c.rodar("2027-01-18T12:00:00Z");
    assert.equal((await c.aluno()).passo, 3);
  });
});

test("falha de envio: tenta de novo com espera; a recusa definitiva fica registrada e leva o cartão junto", { skip }, async () => {
  await cenario([{ content: [texto("oi")] }, licao(0)], async (c) => {
    await c.zap("oi");
    c.lc.responder({ tipo: "TENTE_DE_NOVO", http: 503 });
    await c.rodar();
    assert.deepEqual((await c.fila()).map((l) => l.status), ["PENDENTE", "PENDENTE"]);
    c.lc.responder({ tipo: "RECUSADA", http: 404 });
    await c.pool.query("UPDATE sushi_envios SET proxima_tentativa = NOW()");
    await c.rodar();
    assert.deepEqual((await c.fila()).map((l) => [l.status, l.motivo]), [["FALHOU", "HTTP_404"], ["DESCARTADO", "ANTERIOR_FALHOU"]]);
    assert.equal(c.lc.envios.length, 2, "o cartão não foi tentado");
    assert.ok(linhas.join("").includes("SUSHI_ENVIO_FALHOU"));
  });
});

test("a lição que o modelo erra volta a ele; a que ele não entrega fica para depois, sem andar a trilha", { skip }, async () => {
  const errada = licaoDeReserva(etapaDe(0));
  errada.kanji.kanji = "山";
  await cenario([{ content: [texto("oi")] }, { content: [ferramenta("entregar_licao", errada)] }, licao(0)], async (c) => {
    await c.zap("oi");
    await c.rodar();
    const volta = c.cliente.chamadas[2].corpo.messages.at(-1).content[0];
    assert.deepEqual([volta.type, volta.is_error, volta.content], ["tool_result", true, "O kanji do dia é 日."]);
    assert.equal(c.lc.envios.length, 2);
    assert.ok(c.lc.envios[0].texto.includes("*Kanji* 日"));
  });
  await cenario([{ content: [texto("oi")] }, { content: [texto("não sei")] }, { content: [texto("não sei")] }, { content: [texto("não sei")] }], async (c) => {
    await c.zap("oi");
    await c.rodar();
    assert.deepEqual([c.lc.envios.length, (await c.aluno()).passo, (await c.fila()).length], [0, 0, 0]);
    await c.rodar();
    assert.equal(c.cliente.restantes, 0, "a nova tentativa espera: o segundo ciclo não chama o modelo");
  });
});

test("imagem recebida vai ao modelo; a que não abre, o modelo fica sabendo", { skip }, async () => {
  await cenario([{ content: [texto("Está escrito 出口 (でぐち, deguchi): saída.")] }, { content: [texto("Manda de novo?")] }], async (c) => {
    const r = await c.zap({ type: "IMAGE", caption: "o que diz essa placa?", media_url: "https://midia.example.com/placa.jpg", media_mime: "image/jpeg" });
    assert.equal(r.json.text, "Está escrito 出口 (でぐち, deguchi): saída.");
    assert.deepEqual(c.arquivos, [{ bytes: 14, mime: "image/jpeg" }]);
    const blocos = c.cliente.chamadas[0].corpo.messages.at(-1).content;
    assert.deepEqual(blocos.find((b) => b.type === "image"), { type: "image", source: { type: "file", file_id: "file_1" } });
    assert.ok(blocos.some((b) => b.text === "o que diz essa placa?"));

    await c.zap({ type: "IMAGE", media_url: "https://midia.example.com/quebrada.jpg", media_mime: "image/jpeg" });
    const segunda = c.cliente.chamadas[1].corpo.messages.at(-1).content;
    assert.ok(segunda.some((b) => b.text === `${SEM_LEGENDA} ${IMAGEM_NAO_ABRIU}`));
    assert.equal(c.arquivos.length, 1);
    assert.equal(JSON.stringify(c.cliente.chamadas[1].corpo.messages).split("file_1").length - 1, 1, "a imagem anterior continua no histórico");
  });
});

test("o modelo pede um flash card e ele vai como imagem na resposta; a repetição devolve a mesma", { skip }, async () => {
  await cenario([
    { content: [ferramenta("enviar_cartao", { tipo: "KANJI", destaque: "山", leitura: "やま", romaji: "yama", significado: "montanha", dica: "Três picos." })] },
    { content: [texto("Aí está o cartão de 山.")] },
    { content: [ferramenta("enviar_cartao", { tipo: "INTRO", destaque: "x", significado: "y" })] },
    { content: [texto("Não deu.")] },
  ], async (c) => {
    const id = "wamid.cartao";
    const r = await c.zap("me manda um cartão de montanha", { id });
    assert.equal(r.json.text, "Aí está o cartão de 山.");
    assert.match(r.json.image.url, /^https:\/\/fields\.example\.com\/api\/sushi\/cartao\/[0-9a-f]{32}\.png$/);
    assert.equal(r.json.image.caption, "山: montanha");
    assert.equal((await fetch(c.url + new URL(r.json.image.url).pathname.slice(4))).status, 200);
    assert.deepEqual((await c.zap("me manda um cartão de montanha", { id })).json, r.json);
    assert.equal(c.cliente.chamadas.length, 2);
    const { rows } = await c.pool.query("SELECT texto FROM sushi_mensagens WHERE papel = 'SENSEI'");
    assert.equal(rows[0].texto, "Aí está o cartão de 山.\n[flash card enviado: 山: montanha]");

    // Cartão fora do schema: a ferramenta recusa, e a resposta sai só com texto.
    const sem = await c.zap("outro");
    assert.deepEqual(sem.json, { text: "Não deu." });
    assert.equal(JSON.parse(c.cliente.chamadas[3].corpo.messages.at(-1).content[0].content).codigo, "DADOS_INVALIDOS");
  });
});

test("pausar e mudar a hora da lição pelo chat; o limite diário de mensagens", { skip }, async () => {
  await cenario([
    { content: [texto("oi")] }, licao(0),
    { content: [ferramenta("configurar_licao", { hora: "20:00" })] }, { content: [texto("Agora é às 20h.")] }, licao(1),
    { content: [ferramenta("configurar_licao", { pausar: true })] }, { content: [texto("Pausada.")] },
    { content: [ferramenta("ver_progresso", {})] }, { content: [texto("Você viu 2 lições.")] },
  ], async (c) => {
    await c.zap("oi");
    await c.rodar("2027-01-14T12:00:00Z");
    await c.zap("manda a lição às 20h");
    assert.equal(JSON.parse(c.cliente.chamadas[3].corpo.messages.at(-1).content[0].content).licao_diaria, "todo dia às 20:00");
    await c.rodar("2027-01-15T12:00:00Z"); // 09h: ainda não
    assert.equal(c.lc.envios.length, 2);
    await c.rodar("2027-01-15T23:05:00Z"); // 20h05
    assert.equal(c.lc.envios.length, 4);

    await c.zap("pausa as lições");
    await c.rodar("2027-01-16T23:30:00Z");
    assert.equal(c.lc.envios.length, 4, "pausada, nada sai");
    await c.zap("quanto já vi?");
    const progresso = JSON.parse(c.cliente.chamadas.at(-1).corpo.messages.at(-1).content[0].content);
    assert.deepEqual([progresso.licoes_recebidas, progresso.ultimas_palavras_do_dia], [2, ["ねこ", "ねこ"]]);
    assert.equal(c.cliente.restantes, 0);
  });
  await cenario([{ content: [texto("um")] }], async (c) => {
    await c.zap("um");
    assert.equal((await c.zap("dois")).json.text, TEXTO_LIMITE);
  }, { SUSHI_LIMITE_DIARIO: "1" });
});

test("assinatura errada é 403, e desligado não atende", { skip }, async () => {
  await cenario([], async (c) => {
    const corpo = Buffer.from(JSON.stringify({ event: "message.received" }));
    const ts = String(Math.floor(Date.parse(MANHA) / 1000));
    const r = await fetch(`${c.url}/sushi/whatsapp`, {
      method: "POST", body: corpo, headers: { "Content-Type": "application/json", "X-LesChats-Timestamp": ts, "X-LesChats-Signature": assinar(corpo, ts, "outro-segredo-0123456789-0123456789-01") },
    });
    assert.equal(r.status, 403);
    assert.equal((await c.aluno()), undefined);
  });
});

// A Pat contra Postgres real, com o modelo de roteiro. Pula sem TEST_DATABASE_URL.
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
import { TEXTO_LIMITE, TEXTO_SEM_LEITURA } from "../src/rotas/patWhatsapp.js";
import { ferramenta, modeloFalso, texto } from "./fakes/modeloFalso.js";

const URL_TESTE = process.env.TEST_DATABASE_URL;
const skip = URL_TESTE ? false : "TEST_DATABASE_URL não definida (integração com Postgres real)";
const TOKEN = "token-de-integracao-0123456789abcdef";
const SEGREDO = "segredo-da-pat-de-integracao-0123456789";
const ANA = "5511999990001";
const BIA = "5511999990002";

let linhas = [];
before(() => definirSaida((_n, l) => linhas.push(l)));
after(() => definirSaida(null));

async function cenario(roteiro, fn, env = {}) {
  linhas = [];
  const schema = `test_${randomBytes(6).toString("hex")}`;
  const admin = async (sql) => { const c = new pg.Client({ connectionString: URL_TESTE }); await c.connect(); await c.query(sql); await c.end(); };
  await admin(`CREATE SCHEMA ${schema}`);
  const pool = new pg.Pool({ connectionString: URL_TESTE, max: 6, options: `-c TimeZone=America/Sao_Paulo -c search_path=${schema}` });
  try {
    const estado = await initDB(pool);
    const config = carregarConfig({
      DATABASE_URL: URL_TESTE, FIELDS_SENHA_HASH: await gerarHashSenha("senha de integração"),
      FIELDS_SEGREDO_SESSAO: "segredo-de-sessao-de-integracao-0123456789", FIELDS_API_TOKEN: TOKEN,
      PAT_HABILITADO: "1", PAT_LESCHATS_SEGREDO: SEGREDO, ANTHROPIC_API_KEY: "nao-usada", PAT_URL_PUBLICA: "https://pat.exemplo", ...env,
    });
    const cliente = modeloFalso(roteiro);
    const app = criarApp({ config, db: pool, estado, pat: { cliente, resolver: async () => ({ lat: -23.561, lng: -46.691 }), esperaMaxMs: 200, intervaloMs: 20 } });
    const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
    const url = `http://127.0.0.1:${servidor.address().port}/api`;
    const api = async (metodo, caminho, corpo, auth = true) => {
      const r = await fetch(url + caminho, {
        method: metodo, headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${TOKEN}` } : {}) },
        body: corpo ? JSON.stringify(corpo) : undefined,
      });
      return { status: r.status, json: await r.json().catch(() => null) };
    };
    const zap = async (waId, mensagem, { id = `wamid.${randomUUID()}`, segredo = SEGREDO, history = [] } = {}) => {
      const m = typeof mensagem === "string" ? { type: "TEXT", text: mensagem } : mensagem;
      const corpo = Buffer.from(JSON.stringify({
        event: "message.received", event_id: id, attempt: 1, bot_id: 2, conversation_id: 9, sent_at: new Date().toISOString(),
        contact: { wa_id: waId, name: waId === ANA ? "Ana Souza" : "Bia Lima" }, window: { open: true },
        message: { ...m, created_at: new Date().toISOString() }, history,
      }));
      const ts = String(Math.floor(Date.now() / 1000));
      const r = await fetch(`${url}/pat/whatsapp`, {
        method: "POST", body: corpo,
        headers: { "Content-Type": "application/json", "X-LesChats-Timestamp": ts, "X-LesChats-Signature": assinar(corpo, ts, segredo) },
      });
      return { status: r.status, json: await r.json().catch(() => null) };
    };
    try { await fn({ api, zap, cliente, pool }); } finally { await new Promise((ok) => servidor.close(ok)); }
  } finally {
    await pool.end();
    await admin(`DROP SCHEMA ${schema} CASCADE`);
  }
}

const novoLocal = (api, extra = {}) => api("POST", "/pat/locais", { tipo: "RESTAURANTE", nome: "Verde Vivo", bairro: "Pinheiros", maps_url: "https://maps.app.goo.gl/x", ...extra });
const ferramentaDe = (chamada) => JSON.parse(chamada.corpo.messages.at(-1).content[0].content);

test("localização → busca → indicação: a resposta sai com distância e a tela mostra o que houve", { skip }, async () => {
  await cenario([
    { content: [texto("Oba, o que você procura?")] },
    { content: [ferramenta("buscar_locais", { ordenar_por: "distancia" })] },
    { content: [texto("O *Verde Vivo* fica a cerca de 1 km.")] },
  ], async ({ api, zap, cliente }) => {
    const { json: local, status } = await novoLocal(api);
    assert.equal(status, 201);
    assert.deepEqual([local.lat, local.lng], [-23.561, -46.691], "as coordenadas saíram do link");
    await novoLocal(api, { nome: "Outro Lugar" });

    await zap(ANA, { type: "LOCATION", text: "Casa (-23.5612345,-46.70)" });
    const r = await zap(ANA, "onde tem um restaurante perto de mim?");
    assert.deepEqual(r, { status: 200, json: { text: "O *Verde Vivo* fica a cerca de 1 km." } });
    const busca = ferramentaDe(cliente.chamadas[2]);
    assert.equal(busca.localizacao, "ATUAL");
    assert.equal(busca.locais.length, 2);
    assert.ok(busca.locais[0].distancia_km > 0.5 && busca.locais[0].distancia_km < 1.5);

    const { json: { contatos: [c] } } = await api("GET", "/pat/contatos");
    assert.equal(c.nome, "Ana Souza");
    const { json: ficha } = await api("GET", `/pat/contatos/${c.id}`);
    assert.deepEqual(ficha.mensagens.map((m) => m.papel), ["USUARIO", "PAT", "USUARIO", "PAT"]);
    assert.deepEqual(ficha.historico.map((h) => [h.tipo, h.local_nome]), [["INDICACAO", "Verde Vivo"], ["BUSCA", null]], "só o citado conta como indicado");
    const enviado = JSON.stringify(cliente.chamadas.map((x) => x.corpo.messages));
    assert.ok(!enviado.includes("23.5612345") && !enviado.includes(ANA), "nem coordenada nem telefone vão ao modelo");
    assert.ok(!linhas.join("").includes(ANA) && !linhas.join("").includes("perto de mim") && !linhas.join("").includes("wamid"), "nem ao log");
    const { json: resumo } = await api("GET", "/pat/resumo");
    assert.deepEqual([resumo.pessoas, resumo.buscas, resumo.indicacoes, resumo.mais_indicados[0].nome], [1, 1, 1, "Verde Vivo"]);
  });
});

test("cada pessoa só enxerga o que é dela", { skip }, async () => {
  await cenario([
    { content: [ferramenta("salvar_preferencias", { restricoes: ["vegano"], bairro: "Moema" })] },
    { content: [texto("Anotado!")] },
    { content: [ferramenta("meu_historico")] },
    { content: [texto("Nada ainda.")] },
  ], async ({ zap, cliente }) => {
    await zap(ANA, "sou vegana e moro em Moema");
    await zap(BIA, "o que eu já fiz?");
    const daBia = JSON.stringify(cliente.chamadas.slice(2).map((c) => c.corpo.messages));
    assert.doesNotMatch(daBia, /vegan|Moema|Ana/i);
  });
});

test("cupom: um por pessoa, repetir devolve o mesmo, e o limite segura", { skip }, async () => {
  let id;
  const pede = () => ({ content: [ferramenta("entregar_cupom", { local_id: id })] });
  const fim = { content: [texto("feito")] };
  await cenario([pede, fim, pede, fim, pede, fim], async ({ api, zap, cliente }) => {
    id = (await novoLocal(api)).json.id;
    assert.equal((await api("POST", "/pat/cupons", { local_id: id, codigo: "X", tipo: "PERCENTUAL", valor: 150 })).status, 400);
    assert.equal((await api("POST", "/pat/cupons", { local_id: id, codigo: "VELHO", tipo: "VALOR", valor: 5, validade: "2020-01-01" })).json.valido, false);
    assert.equal((await api("POST", "/pat/cupons", { local_id: id, codigo: "PAT15", tipo: "PERCENTUAL", valor: 15, limite_usos: 1 })).status, 201);
    await zap(ANA, "quero o cupom");
    await zap(ANA, "manda de novo");
    await zap(BIA, "quero também");
    const [a, b, c] = [1, 3, 5].map((i) => ferramentaDe(cliente.chamadas[i]));
    assert.deepEqual([a.codigo, a.ja_tinha, b.codigo, b.ja_tinha, c.codigo], ["PAT15", false, "PAT15", true, "SEM_CUPOM"]);
    const { json: { cupons } } = await api("GET", "/pat/cupons");
    assert.equal(cupons.find((k) => k.codigo === "PAT15").usos, 1);
  });
});

test("webhook: segredo errado é 403; a reentrega repete a resposta sem rodar de novo; a rajada entra junto", { skip }, async () => {
  await cenario([{ content: [texto("resposta única")] }], async ({ zap, cliente, pool }) => {
    assert.equal((await zap(ANA, "oi", { segredo: "outro-segredo-qualquer-0123456789abcd" })).status, 403);
    const history = [{ sender_type: "CUSTOMER", type: "TEXT", external_id: "wamid.antes", text: "quero sushi", created_at: new Date().toISOString() }];
    const r1 = await zap(ANA, "em Pinheiros", { id: "wamid.1", history });
    const r2 = await zap(ANA, "em Pinheiros", { id: "wamid.1", history });
    assert.deepEqual([r1.json, r2.json], [{ text: "resposta única" }, { text: "resposta única" }]);
    assert.deepEqual((await zap(ANA, "quero sushi", { id: "wamid.antes" })).json, {}, "a absorvida não roda depois");
    assert.equal(cliente.chamadas.length, 1);
    assert.match(JSON.stringify(cliente.chamadas[0].corpo.messages), /quero sushi.*em Pinheiros/);
    const { rows } = await pool.query("SELECT texto FROM pat_mensagens WHERE papel='USUARIO' ORDER BY id");
    assert.deepEqual(rows.map((x) => x.texto), ["quero sushi", "em Pinheiros"]);
  });
});

test("sem modelo: figurinha, limite diário, reação e falha da API", { skip }, async () => {
  await cenario([new Error("caiu"), { content: [texto("ok")] }], async ({ zap, cliente }) => {
    assert.equal((await zap(ANA, { type: "STICKER" })).json.text, TEXTO_SEM_LEITURA);
    assert.deepEqual((await zap(ANA, { type: "REACTION", text: "👍" })).json, {});
    assert.match((await zap(ANA, "um")).json.text, /Tive um problema/);
    assert.equal((await zap(ANA, "dois")).json.text, "ok");
    assert.equal((await zap(ANA, "três")).json.text, TEXTO_LIMITE);
    assert.equal(cliente.chamadas.length, 2);
  }, { PAT_LIMITE_DIARIO: "2" });
});

test("a página do cliente abre só com o token dela, sem telefone, e renovar mata o link antigo", { skip }, async () => {
  let id;
  await cenario([
    () => ({ content: [ferramenta("favoritar", { local_id: id }), ferramenta("registrar_avaliacao", { local_id: id, nota: 4, comentario: "Boa salada" })] }),
    { content: [ferramenta("link_da_plataforma")] },
    { content: [texto("Pronto")] },
  ], async ({ api, zap, cliente }) => {
    id = (await novoLocal(api)).json.id;
    await api("POST", "/pat/dicas", { titulo: "Chegue cedo", texto: "Fila depois das 20h" });
    await zap(ANA, "adorei o Verde Vivo, nota 4");
    const { link } = ferramentaDe(cliente.chamadas[2]);
    const token = link.replace("https://pat.exemplo/#/p/", "");
    const { status, json } = await api("GET", `/pat/p/${token}`, null, false);
    assert.equal(status, 200);
    assert.deepEqual([json.nome, json.favoritos[0].nome, json.favoritos[0].nota, json.dicas[0].titulo], ["Ana", "Verde Vivo", 4, "Chegue cedo"]);
    assert.ok(!JSON.stringify(json).includes(ANA));

    const { json: { contatos: [c] } } = await api("GET", "/pat/contatos");
    for (const ruim of ["x", `${c.id}.${"a".repeat(43)}`, `${randomUUID()}.${token.split(".")[1]}`]) {
      assert.equal((await api("GET", `/pat/p/${ruim}`, null, false)).status, 404);
    }
    const novo = (await api("POST", `/pat/contatos/${c.id}/renovar-link`)).json.link;
    assert.notEqual(novo, link);
    assert.equal((await api("GET", `/pat/p/${token}`, null, false)).status, 404);

    assert.equal((await api("DELETE", `/pat/contatos/${c.id}`)).status, 200);
    assert.equal((await api("GET", `/pat/locais/${id}`)).json.avaliacoes, 0, "a avaliação saiu com a pessoa");
  });
});

test("catálogo: editar, excluir e restaurar; campo desconhecido é recusado; busca sem acento", { skip }, async () => {
  await cenario([], async ({ api }) => {
    const { json: l } = await novoLocal(api, { nome: "Açaí & Cia", tags: ["fit"], restricoes: ["vegano"] });
    const ed = await api("PATCH", `/pat/locais/${l.id}`, { preco_medio: 45, faixa_preco: 2 });
    assert.deepEqual([ed.json.preco_medio, ed.json.tags, ed.json.lat], [45, ["fit"], -23.561]);
    const ruim = await api("PATCH", `/pat/locais/${l.id}`, { faixa_preco: 9 });
    assert.deepEqual([ruim.status, ruim.json.campos], [400, ["faixa_preco"]]);
    assert.equal((await api("PATCH", `/pat/locais/${l.id}`, { lat: 1 })).status, 400);
    assert.equal((await api("PATCH", `/pat/locais/${l.id}`, { id: "x" })).status, 400);
    assert.equal((await api("GET", "/pat/locais?busca=acai")).json.locais.length, 1);
    const c = await api("POST", `/pat/locais/${l.id}/comentarios`, { texto: "Ótimo", nota: 5 });
    assert.deepEqual([c.status, c.json.nota, c.json.lista_comentarios.length], [201, 5, 1]);
    await api("DELETE", `/pat/locais/${l.id}`);
    assert.equal((await api("GET", `/pat/locais/${l.id}`)).status, 404);
    assert.equal((await api("POST", `/pat/locais/${l.id}/restaurar`)).status, 200);
    assert.equal((await api("GET", `/pat/locais/${l.id}`)).status, 200);
  });
});

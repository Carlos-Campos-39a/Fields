// O Papa-léguas contra Postgres real, com o modelo de roteiro. Pula sem TEST_DATABASE_URL.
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
import { TEXTO_AUDIO, TEXTO_LIMITE } from "../src/rotas/papaWhatsapp.js";
import { ferramenta, modeloFalso, texto } from "./fakes/modeloFalso.js";

const URL_TESTE = process.env.TEST_DATABASE_URL;
const skip = URL_TESTE ? false : "TEST_DATABASE_URL não definida (integração com Postgres real)";
const TOKEN = "token-de-integracao-0123456789abcdef";
const SEGREDO = "segredo-do-papa-de-integracao-0123456789";
const HASH = await gerarHashSenha("senha de integração");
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
  // O relógio parte de uma quinta, 14/01/2027 (09h em Brasília), e anda com o real: a assinatura o usa.
  const inicio = Date.now();
  const agoraMs = () => Date.parse("2027-01-14T12:00:00Z") + (Date.now() - inicio);
  try {
    const estado = await initDB(pool);
    const config = carregarConfig({
      DATABASE_URL: URL_TESTE, FIELDS_SENHA_HASH: HASH, FIELDS_SEGREDO_SESSAO: "segredo-de-sessao-de-integracao-0123456789", FIELDS_API_TOKEN: TOKEN,
      PAPA_HABILITADO: "1", PAPA_LESCHATS_SEGREDO: SEGREDO, ANTHROPIC_API_KEY: "nao-usada", ...env,
    });
    const cliente = modeloFalso(roteiro);
    const app = criarApp({ config, db: pool, estado, papa: { cliente, relogio: () => new Date(agoraMs()), esperaMaxMs: 200, intervaloMs: 20 } });
    const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
    const url = `http://127.0.0.1:${servidor.address().port}/api`;
    const api = async (metodo, caminho, corpo) => {
      const r = await fetch(url + caminho, {
        method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` }, body: corpo ? JSON.stringify(corpo) : undefined,
      });
      return { status: r.status, json: await r.json().catch(() => null) };
    };
    const zap = async (waId, mensagem, { id = `wamid.${randomUUID()}`, history = [] } = {}) => {
      const m = typeof mensagem === "string" ? { type: "TEXT", text: mensagem } : mensagem;
      const agora = new Date(agoraMs()).toISOString();
      const corpo = Buffer.from(JSON.stringify({
        event: "message.received", event_id: id, attempt: 1, bot_id: 3, conversation_id: 9, sent_at: agora,
        contact: { wa_id: waId, name: waId === ANA ? "Ana Souza" : "Bia Lima" }, window: { open: true }, message: { ...m, created_at: agora }, history,
      }));
      const ts = String(Math.floor(agoraMs() / 1000));
      const r = await fetch(`${url}/papa/whatsapp`, {
        method: "POST", body: corpo, headers: { "Content-Type": "application/json", "X-LesChats-Timestamp": ts, "X-LesChats-Signature": assinar(corpo, ts, SEGREDO) },
      });
      return { status: r.status, json: await r.json().catch(() => null) };
    };
    const ficha = async (nome = "Ana Souza") => {
      const { json } = await api("GET", "/papa/corredores");
      return (await api("GET", `/papa/corredores/${json.corredores.find((c) => c.nome === nome).id}`)).json;
    };
    try { await fn({ api, zap, cliente, pool, ficha }); } finally { await new Promise((ok) => servidor.close(ok)); }
  } finally {
    await pool.end();
    await admin(`DROP SCHEMA ${schema} CASCADE`);
  }
}

const resultado = (chamada, i = 0) => JSON.parse(chamada.corpo.messages.at(-1).content[i].content);
const contexto = (chamada) => JSON.parse(/<contexto>\n(.*)\n<\/contexto>/s.exec(chamada.corpo.messages.at(-1).content[0].text)[1]);
const fim = { content: [texto("feito")] };
/** Um corredor pronto, sem gastar o roteiro: uma foto sem legenda não chega ao modelo. */
const chegar = async (c, waId = ANA) => { await c.zap(waId, { type: "IMAGE" }); return (await c.ficha(waId === ANA ? "Ana Souza" : "Bia Lima")).corredor.id; };

test("plano ditado, treino por áudio, e o planejado contra o feito", { skip }, async () => {
  await cenario([
    { content: [ferramenta("salvar_plano", { modo: "NOVO", nome: "10 km de março", sessoes: [
      { data: "2027-01-12", tipo: "LEVE", distancia_km: 6 }, { data: "2027-01-14", tipo: "RITMO", distancia_km: 8, ritmo: "5:20" },
      { data: "2027-01-17", tipo: "LONGO", distancia_km: 14 }] })] },
    { content: [texto("Plano guardado: 3 sessões.")] },
    { content: [ferramenta("registrar_treino", { data: "2027-01-14", tipo: "RITMO", distancia_km: 8.2, duracao: "0:43:00", esforco: 7 })] },
    { content: [texto("Mandou bem!")] },
  ], async (c) => {
    await c.zap(ANA, "meu plano: terça 6 leve, quinta 8 ritmo, domingo 14");
    assert.deepEqual((({ sessoes_gravadas, primeira, ultima }) => [sessoes_gravadas, primeira, ultima])(resultado(c.cliente.chamadas[1])), [3, "2027-01-12", "2027-01-17"]);
    const r = await c.zap(ANA, { type: "AUDIO", transcription: { text: "corri oito e duzentos em quarenta e três minutos" } });
    assert.deepEqual(r, { status: 200, json: { text: "Mandou bem!" } });

    const ctx = contexto(c.cliente.chamadas[2]);
    assert.equal(ctx.agora, "quinta-feira, 2027-01-14 09:00");
    assert.deepEqual(ctx.sessoes_desta_e_da_proxima_semana.map((s) => s.situacao), ["PERDIDA", "HOJE", "FUTURA"]);
    const d = resultado(c.cliente.chamadas[3]);
    assert.deepEqual([d.treino.ritmo, d.sessao_do_plano.situacao, d.sessao_do_plano.distancia, d.semana.aderencia], ["5:15/km", "FEITA", "8 km", "33%"]);
    assert.ok(d.medalhas_novas.some((m) => m.nome === "Largada"));
    assert.equal(d.recordes_batidos, undefined, "a primeira marca não é recorde batido");

    const p = await c.ficha();
    assert.deepEqual([p.treinos[0].origem, p.treinos[0].duracao_s, p.semana.distancia_m, p.plano.nome], ["CHAT", 2580, 8200, "10 km de março"]);
    assert.deepEqual(p.sessoes.map((s) => s.status), ["PERDIDA", "FEITA", "FUTURA"]);
    const enviado = JSON.stringify(c.cliente.chamadas.map((x) => x.corpo.messages));
    assert.ok(!enviado.includes(ANA), "o telefone não vai ao modelo");
    const log = linhas.join("");
    assert.ok(!log.includes(ANA) && !log.includes("quarenta e três") && !log.includes("wamid") && !log.includes(SEGREDO), "nem ao log");
  });
});

test("repetição pelo event_id não roda de novo, e a rajada entra uma vez só", { skip }, async () => {
  const grava = (km) => ({ content: [ferramenta("registrar_treino", { data: "2027-01-13", tipo: "LEVE", distancia_km: km })] });
  await cenario([grava(5), fim, fim], async (c) => {
    const a = await c.zap(ANA, "corri 5 ontem", { id: "wamid.A" });
    assert.deepEqual(await c.zap(ANA, "corri 5 ontem", { id: "wamid.A" }), a);
    assert.equal(c.cliente.chamadas.length, 2);
    assert.equal((await c.ficha()).treinos.length, 1);
    const historia = [{ sender_type: "CUSTOMER", type: "TEXT", text: "aliás", external_id: "wamid.B", created_at: "2027-01-14T11:59:50Z" }];
    await c.zap(ANA, "foi leve", { id: "wamid.C", history: historia });
    assert.deepEqual(c.cliente.chamadas[2].corpo.messages.at(-1).content.slice(1).map((b) => b.text), ["aliás", "foi leve"]);
    assert.deepEqual((await c.zap(ANA, "aliás", { id: "wamid.B" })).json, {}, "já atendida na rajada");
  });
});

test("cada corredor só enxerga e só mexe no que é dele", { skip }, async () => {
  let daAna;
  await cenario([
    () => ({ content: [ferramenta("apagar_treino", { treino_id: daAna }), ferramenta("listar_treinos"), ferramenta("corrigir_treino", { treino_id: daAna, distancia_km: 1 })] }),
    fim,
  ], async (c) => {
    const ana = await chegar(c);
    const bia = await chegar(c, BIA);
    daAna = (await c.api("POST", `/papa/corredores/${ana}/treinos`, { data: "2027-01-13", tipo: "LEVE", distancia_km: 7, sensacao: "pernas de chumbo" })).json.treino.id;
    await c.zap(BIA, "apaga o treino");
    assert.deepEqual([0, 1, 2].map((i) => resultado(c.cliente.chamadas[1], i)).map((r) => r.codigo ?? r.total), ["NAO_ENCONTRADO", 0, "NAO_ENCONTRADO"]);
    assert.doesNotMatch(JSON.stringify(c.cliente.chamadas), /chumbo|Ana Souza/);
    assert.equal((await c.api("PATCH", `/papa/corredores/${bia}/treinos/${daAna}`, { distancia_km: 1 })).status, 404);
    const tenis = (await c.api("POST", `/papa/corredores/${ana}/tenis`, { nome: "Azul" })).json.id;
    assert.deepEqual((await c.api("POST", `/papa/corredores/${bia}/treinos`, { data: "2027-01-13", tipo: "LEVE", distancia_km: 7, tenis_id: tenis })).json.campos, ["tenis_id"]);
    assert.equal((await c.ficha()).treinos.length, 1);
  });
});

test("limite diário e mensagem que não dá para ler respondem sem o modelo", { skip }, async () => {
  await cenario([fim, fim], async (c) => {
    assert.equal((await c.zap(ANA, { type: "AUDIO", transcription_error: "failed" })).json.text, TEXTO_AUDIO);
    await c.zap(ANA, "oi");
    await c.zap(ANA, "oi de novo");
    assert.equal((await c.zap(ANA, "mais uma")).json.text, TEXTO_LIMITE);
    assert.equal(c.cliente.chamadas.length, 2);
  }, { PAPA_LIMITE_DIARIO: "2" });
});

test("tela: corrigir refaz recorde, medalha e sessão; duplicado pede confirmação", { skip }, async () => {
  await cenario([], async (c) => {
    const base = `/papa/corredores/${await chegar(c)}`;
    const treino = { data: "2027-01-12", tipo: "LEVE", distancia_km: 50 };
    const { json: r, status } = await c.api("POST", `${base}/treinos`, treino);
    assert.equal(status, 201);
    assert.ok(r.conquistas.some((x) => x.codigo === "DISTANCIA_42K"));
    assert.equal((await c.api("POST", `${base}/treinos`, treino)).json.codigo, "POSSIVEL_DUPLICADO");
    assert.equal((await c.api("POST", `${base}/treinos`, { ...treino, distancia_km: 10, duracao: "1:05" })).json.codigo, "RITMO_IMPLAUSIVEL");

    await c.api("PATCH", `${base}/treinos/${r.treino.id}`, { distancia_km: 5 });
    let p = await c.ficha();
    const ganhas = () => p.conquistas.filter((x) => x.ganha).map((x) => x.codigo);
    assert.deepEqual(ganhas(), ["PRIMEIRO_TREINO", "DISTANCIA_5K"], "a medalha dos 42 km foi embora com o erro");
    assert.ok(p.conquistas.every((x) => x.ganha === Boolean(x.conquistada_em)));

    // O plano chega depois do treino e casa com ele; mudar o dia do treino para outra semana solta a sessão.
    await c.api("POST", `${base}/plano`, { modo: "NOVO", sessoes: [{ data: "2027-01-12", tipo: "LEVE", distancia_km: 5 }, { data: "2027-01-15", tipo: "LEVE", distancia_km: 5 }] });
    p = await c.ficha();
    assert.deepEqual(p.sessoes.map((s) => s.status), ["FEITA", "FUTURA"]);
    await c.api("PATCH", `${base}/treinos/${r.treino.id}`, { data: "2027-01-05" });
    p = await c.ficha();
    assert.deepEqual([p.treinos[0].sessao_id, p.sessoes[0].status], [null, "PERDIDA"]);
    assert.equal((await c.api("DELETE", `${base}/treinos/${r.treino.id}`)).status, 200);
    p = await c.ficha();
    assert.deepEqual([p.treinos.length, ganhas().length, p.recordes.length], [0, 0, 0]);
  });
});

test("plano: trocar as semanas guarda o que foi feito, e um plano novo aposenta o velho", { skip }, async () => {
  await cenario([], async (c) => {
    const base = `/papa/corredores/${await chegar(c)}`;
    const s = (data, km, tipo = "LEVE") => ({ data, tipo, distancia_km: km });
    const plano = (modo, ...sessoes) => c.api("POST", `${base}/plano`, { modo, sessoes });
    await c.api("POST", `${base}/treinos`, s("2027-01-12", 6));
    await plano("NOVO", s("2027-01-12", 6), s("2027-01-15", 8), s("2027-01-20", 9));
    const { json: t } = await plano("SUBSTITUIR_SEMANAS", s("2027-01-12", 7), s("2027-01-16", 10));
    assert.deepEqual([t.gravadas, t.trocadas], [1, 1]);
    const datas = async () => (await c.ficha()).sessoes.map((x) => [x.data, x.distancia_m, x.status]);
    assert.deepEqual(await datas(), [["2027-01-12", 6000, "FEITA"], ["2027-01-16", 10000, "FUTURA"], ["2027-01-20", 9000, "FUTURA"]]);
    await plano("NOVO", s("2027-01-14", 5), s("2027-01-19", 5));
    assert.deepEqual(await datas(), [["2027-01-12", 6000, "FEITA"], ["2027-01-14", 5000, "HOJE"], ["2027-01-19", 5000, "FUTURA"]], "do velho, só o passado");
    await plano("NOVO", s("2027-01-11", 5), s("2027-01-12", 6));
    assert.deepEqual(await datas(), [["2027-01-11", 5000, "PERDIDA"], ["2027-01-12", 6000, "FEITA"]], "o treino passa para o plano que começou antes");
    assert.equal((await c.api("POST", "/papa/ler-plano", { texto: "ter 5 km", inicio: "2027-01-11" })).json.sessoes[0].data, "2027-01-12");
  });
});

test("tênis e dores: o único tênis pega os treinos, o usado se aposenta, a dor que passa vira volta", { skip }, async () => {
  await cenario([], async (c) => {
    const base = `/papa/corredores/${await chegar(c)}`;
    const { json: azul } = await c.api("POST", `${base}/tenis`, { nome: "Azul", km_inicial: 550 });
    await c.api("POST", `${base}/treinos`, { data: "2027-01-10", tipo: "LONGO", distancia_km: 12.5 });
    await c.api("POST", `${base}/treinos`, { data: "2027-01-11", tipo: "FORCA", duracao: "40:00" });
    let p = await c.ficha();
    assert.deepEqual([p.tenis[0].km, p.tenis[0].limite_km, p.treinos[1].tenis_id], [562.5, 600, null]);
    assert.equal((await c.api("DELETE", `${base}/tenis/${azul.id}`)).json.codigo, "TENIS_EM_USO");
    const { json: novo } = await c.api("POST", `${base}/tenis`, { nome: "Verde", principal: true });
    await c.api("PATCH", `${base}/tenis/${azul.id}`, { aposentado: true, principal: true });
    p = await c.ficha();
    assert.deepEqual(p.tenis.map((t) => [t.id === novo.id, t.principal, t.aposentado]), [[true, true, false], [false, false, true]]);

    const { json: dor } = await c.api("POST", `${base}/dores`, { parte: "joelho direito", intensidade: 4, desde: "2027-01-10" });
    await c.api("PATCH", `${base}/dores/${dor.id}`, { resolvida: true });
    const { json: volta } = await c.api("POST", `${base}/treinos`, { data: "2027-01-14", tipo: "LEVE", distancia_km: 3 });
    assert.ok(volta.conquistas.some((x) => x.codigo === "DE_VOLTA"));
    assert.equal(volta.tenis.nome, "Verde");
    assert.deepEqual((await c.api("PATCH", `${base}/perfil`, { meta_treinos_semana: 2, objetivo: "sub-50" })).json, { meta_treinos_semana: 2, objetivo: "sub-50" });
    assert.equal((await c.ficha()).semana.cumprida, true, "2 na semana, com a meta em 2");
    assert.equal((await c.api("DELETE", base)).status, 200);
    assert.equal((await c.pool.query("SELECT COUNT(*)::int AS n FROM papa_treinos")).rows[0].n, 0);
  });
});

test("academia por mensagens: o exercício seguinte entra no mesmo treino, e a carga vira recorde", { skip }, async () => {
  let deHoje;
  const supino = (carga_kg) => ({ nome: "Supino reto", series: 3, repeticoes: 10, carga_kg });
  await cenario([
    { content: [ferramenta("registrar_treino", { data: "2027-01-14", tipo: "FORCA", atividade: "peito", exercicios: [supino(62.5)] })] }, fim,
    () => ({ content: [ferramenta("corrigir_treino", { treino_id: deHoje, mais_exercicios: [{ nome: "Prancha", series: 3, duracao: "0:01:00" }] }), ferramenta("ver_exercicio", { nome: "supino" })] }), fim,
  ], async (c) => {
    const base = `/papa/corredores/${await chegar(c)}`;
    await c.api("POST", `${base}/treinos`, { data: "2027-01-12", tipo: "FORCA", exercicios: [supino(60)] });
    await c.zap(ANA, "supino 3x10 com 62 e meio");
    const d = resultado(c.cliente.chamadas[1]);
    assert.deepEqual(d.recordes_batidos, [{ modalidade: "FORCA", recorde: "maior carga: Supino reto", valor: "62.5 kg", data: "2027-01-14", anterior: "60 kg" }]);
    deHoje = d.treino.id;
    await c.zap(ANA, "prancha 3 de 1 minuto");
    const ctx = contexto(c.cliente.chamadas[2]);
    assert.deepEqual([ctx.exercicios_conhecidos, ctx.ultimos_treinos[0].exercicios], [["Supino reto"], ["Supino reto 3x10 62.5 kg"]]);
    assert.deepEqual(resultado(c.cliente.chamadas[3]).treino.exercicios, ["Supino reto 3x10 62.5 kg", "Prancha 3x1:00"]);
    assert.deepEqual(resultado(c.cliente.chamadas[3], 1).exercicios[0].historico, ["2027-01-12: 60 kg", "2027-01-14: 62.5 kg"]);
    const p = await c.ficha();
    assert.deepEqual([p.treinos.length, p.treinos[1].volume_kg, p.semana.distancia_m, p.exercicios.length], [2, 1875, 0, 2]);
  });
});

test("tela: modalidades gravam, repetem pedindo confirmação e trocam de tipo sem deixar sobra", { skip }, async () => {
  await cenario([], async (c) => {
    const base = `/papa/corredores/${await chegar(c)}`;
    await c.api("POST", `${base}/tenis`, { nome: "Azul" });
    const grava = (t) => c.api("POST", `${base}/treinos`, { data: "2027-01-13", ...t });
    const perna = { tipo: "FORCA", exercicios: [{ nome: "Agachamento", series: 4, repeticoes: 8, carga_kg: 80 }] };
    const { json: r } = await grava(perna);
    assert.equal((await grava({ tipo: "FORCA", exercicios: [{ nome: "Remada", series: 3, repeticoes: 10, carga_kg: 50 }] })).status, 201, "outro treino no mesmo dia");
    assert.equal((await grava(perna)).json.codigo, "POSSIVEL_DUPLICADO");
    assert.equal((await grava({ tipo: "BIKE", distancia_km: 30, duracao: "1:00:00" })).json.tenis, null);
    const { json: h } = await grava({ tipo: "HYROX", duracao: "20:00", estacoes: [{ estacao: "SKIERG", duracao: "4:30" }, { estacao: "CORRIDA", distancia_m: 1000, duracao: "5:00" }] });
    assert.deepEqual(h.treino.estacoes, [{ estacao: "SKIERG", duracao_s: 270 }, { estacao: "CORRIDA", duracao_s: 300, distancia_m: 1000 }]);
    assert.deepEqual((await grava({ tipo: "LEVE", distancia_km: 5, estacoes: [{ estacao: "REMO" }] })).json.campos, ["estacoes"]);

    assert.equal((await c.api("PATCH", `${base}/treinos/${r.treino.id}`, { tipo: "OUTRO", atividade: "Yoga", exercicios: null, duracao: "50:00" })).json.treino.exercicios, null);
    assert.equal((await c.api("PATCH", `${base}/treinos/${h.treino.id}`, { tipo: "LEVE", distancia_km: 4 })).json.treino.estacoes, null);
    const p = await c.ficha();
    assert.equal(p.tenis[0].km, 0);
    assert.deepEqual(p.modalidades.filter((m) => m.treinos).map((m) => m.codigo), ["CORRIDA", "FORCA", "BIKE", "OUTRO"]);
    await initDB(c.pool);
    assert.equal((await c.ficha()).treinos.length, p.treinos.length, "subir de novo não mexe no que está gravado");
  });
});

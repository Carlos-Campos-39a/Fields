// Os avisos contra Postgres REAL (pula sem TEST_DATABASE_URL). O que só o banco prova: o mesmo aviso não
// sai duas vezes (ciclos repetidos, dois processos ao mesmo tempo, morte depois do POST), a repetição
// anda, a janela fechada espera e sai, a falha não some, e nada antigo começa a tocar.

import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { initDB } from "../src/db/schema.js";
import { TENTATIVAS_MAX, avisosParaContexto, ciclo, conferir, liberarEsperando } from "../src/servicos/avisos.js";
import { gravarCanal } from "../src/servicos/whatsapp.js";
import * as entradas from "../src/servicos/entradas.js";
import { executeWrite } from "../src/agente/ferramentas.js";
import { definirSaida } from "../src/lib/log.js";

const URL_TESTE = process.env.TEST_DATABASE_URL;
const skip = URL_TESTE ? false : "TEST_DATABASE_URL não definida (integração com Postgres real)";
const SSL = process.env.TEST_DATABASE_SSL === "true" ? { rejectUnauthorized: false } : false;
const CTX = { origem: "web", turnoId: null, comentariosMigrados: true };

let logs = [];
before(() => definirSaida((_n, l) => logs.push(JSON.parse(l))));
after(() => definirSaida(null));
beforeEach(() => { logs = []; });

/** Uma Les Chats falsa com a idempotência do contrato: a mesma chave devolve a mesma mensagem. */
function lesChats(responder = () => null) {
  const mensagens = new Map();
  const pedidos = [];
  return {
    mensagens, pedidos, statusDe: () => "SENT",
    async enviar(p) {
      pedidos.push(p);
      const r = responder(p, pedidos.length);
      if (r) return r;
      if (!mensagens.has(p.chave)) mensagens.set(p.chave, { id: String(900 + mensagens.size), ...p });
      return { tipo: "ENVIADA", id: mensagens.get(p.chave).id, status: "PENDING" };
    },
    async consultar({ mensagemId }) { return { tipo: "ENVIADA", id: mensagemId, status: this.statusDe() }; },
  };
}

async function cenario(fn) {
  const schema = `test_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: URL_TESTE, ssl: SSL });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new pg.Pool({ connectionString: URL_TESTE, ssl: SSL, max: 6, options: `-c TimeZone=America/Sao_Paulo -c search_path=${schema}` });
  pool.on("error", () => {});
  try {
    await initDB(pool);
    await gravarCanal(pool, { waId: "5511999998888", conversationId: 7, botId: 1 });
    const criar = async (campos) => (await entradas.criarEntrada(pool, CTX, { type: "reminder", title: "Remédio", content: "Remédio", ...campos })).valor;
    const rodar = (enviador, iso, extra = {}) => ciclo(pool, { enviador, template: null, horaDoResumo: null, comentariosMigrados: true, relogio: () => new Date(iso), ...extra });
    const linhas = async () => (await pool.query("SELECT * FROM avisos_envios ORDER BY criado_em")).rows;
    await fn({ pool, criar, rodar, linhas });
    assert.deepEqual(logs.filter((l) => l.evento === "AVISO_ERRO"), []);
    assert.doesNotMatch(JSON.stringify(logs), /Remédio/, "texto do Carlos no log");
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
}

test("toca na hora, uma vez só — em ciclos repetidos e com dois processos juntos; sem aviso, nunca", { skip }, () => cenario(async ({ pool, criar, rodar }) => {
  await criar({ date: "2026-10-05", time: "08:00", avisar_min: 0 });
  await criar({ title: "Calado", date: "2026-10-05", time: "08:00" });
  const lc = lesChats();
  await rodar(lc, "2026-10-05T10:59:00Z");
  assert.equal(lc.pedidos.length, 0);
  await Promise.all([rodar(lc, "2026-10-05T11:00:10Z"), rodar(lc, "2026-10-05T11:00:10Z"), rodar(lc, "2026-10-05T11:00:10Z")]);
  await rodar(lc, "2026-10-05T11:00:40Z");
  assert.deepEqual(lc.pedidos.map((p) => [p.conversationId, p.botId, p.texto]), [["7", "1", "🔔 *Remédio*"]]);
  const [aviso] = await avisosParaContexto(pool, "turno-x");
  assert.deepEqual([aviso.texto, aviso.entregue], ["🔔 *Remédio*", true]);
  // Depois de o Carlos falar, o modelo já soube: não repete no turno seguinte.
  await pool.query("INSERT INTO agente_turnos (id, canal, criado_em) VALUES ('t1', 'whatsapp', NOW() + INTERVAL '1 second')");
  assert.deepEqual(await avisosParaContexto(pool, "t2"), []);
}));

test("morreu depois do POST: a retentativa leva a mesma chave, e a Les Chats não manda outra", { skip }, () => cenario(async ({ pool, criar, rodar, linhas }) => {
  await criar({ date: "2026-10-05", time: "08:00", avisar_min: 0 });
  const lc = lesChats();
  const morre = { ...lc, async enviar(p) { await lc.enviar(p); throw new Error("morreu"); } };
  await rodar(morre, "2026-10-05T11:00:10Z");
  logs = []; // o AVISO_ERRO acima é o esperado
  assert.equal((await linhas())[0].status, "PENDENTE");
  await rodar(lc, "2026-10-05T11:00:40Z");
  assert.equal(lc.pedidos.length, 1, "o aluguel ainda vale");
  await pool.query("UPDATE avisos_envios SET proxima_tentativa = NOW()");
  await rodar(lc, "2026-10-05T11:03:00Z");
  assert.equal(lc.pedidos.length, 2);
  assert.equal(lc.mensagens.size, 1);
  assert.equal((await linhas())[0].status, "ENVIADO");
}));

test("a repetição anda a data (origem sistema no histórico), e dias fora do ar viram um aviso só", { skip }, () => cenario(async ({ pool, criar, rodar, linhas }) => {
  const e = await criar({ date: "2026-10-05", time: "08:00", repetir: "DIARIA" });
  assert.equal(e.avisar_min, 0, "repetir pede aviso");
  const lc = lesChats();
  await rodar(lc, "2026-10-05T11:00:10Z");
  await rodar(lc, "2026-10-06T11:00:10Z");
  assert.equal(lc.pedidos.length, 2);
  await rodar(lc, "2026-10-20T15:00:00Z");
  assert.equal(lc.pedidos.length, 2, "o de 13 dias atrás é notícia velha");
  assert.deepEqual((await linhas()).at(-1).motivo, "ATRASADO_DEMAIS");
  const { rows: [r] } = await pool.query("SELECT date FROM entries WHERE id = $1", [e.id]);
  assert.equal(r.date, "2026-10-21");
  const { rows: h } = await pool.query("SELECT DISTINCT origem FROM historico WHERE entidade_id = $1 AND acao = 'ATUALIZADO'", [e.id]);
  assert.deepEqual(h, [{ origem: "sistema" }]);
}));

test("todo dia 31: fevereiro usa o último dia, salvar pela tela sem mudar a data não esquece, e março volta ao 31", { skip }, () => cenario(async ({ pool, criar, rodar }) => {
  const e = await criar({ date: "2027-01-31", time: "08:00", repetir: "MENSAL" });
  const data = async () => (await pool.query("SELECT date FROM entries WHERE id = $1", [e.id])).rows[0].date;
  await rodar(lesChats(), "2027-01-31T11:00:10Z");
  assert.equal(await data(), "2027-02-28");
  await entradas.atualizarEntrada(pool, CTX, e.id, { title: "Remédio 2", date: "2027-02-28" });
  await rodar(lesChats(), "2027-02-28T11:00:10Z");
  assert.equal(await data(), "2027-03-31");
}));

test("adiar toca de novo na nova hora; excluir antes do envio cala", { skip }, () => cenario(async ({ pool, criar, rodar, linhas }) => {
  const a = await criar({ date: "2026-10-05", time: "08:00", avisar_min: 0 });
  const lc = lesChats();
  await rodar(lc, "2026-10-05T11:00:10Z");
  await entradas.atualizarEntrada(pool, CTX, a.id, { time: "08:30" });
  await rodar(lc, "2026-10-05T11:10:00Z");
  assert.equal(lc.pedidos.length, 1);
  await rodar(lc, "2026-10-05T11:30:10Z");
  assert.equal(lc.pedidos.length, 2);

  const b = await criar({ title: "Outro", content: "x", date: "2026-10-05", time: "09:00", avisar_min: 0 });
  await rodar(lesChats(() => ({ tipo: "JANELA_FECHADA" })), "2026-10-05T12:00:10Z");
  await entradas.excluirEntrada(pool, CTX, b.id);
  await liberarEsperando(pool);
  await rodar(lc, "2026-10-05T12:01:00Z");
  assert.equal(lc.pedidos.length, 2);
  assert.equal((await linhas()).find((l) => l.entrada_id === b.id).motivo, "ENTRADA_EXCLUIDA");
}));

test("janela fechada: espera, e sai quando ele escreve; com template, vai junto no pedido", { skip }, () => cenario(async ({ pool, criar, rodar, linhas }) => {
  await criar({ date: "2026-10-05", time: "08:00", avisar_min: 0 });
  let aberta = false;
  const lc = lesChats(() => (aberta ? null : { tipo: "JANELA_FECHADA" }));
  await rodar(lc, "2026-10-05T11:00:10Z", { template: { nome: "lembrete", idioma: "pt_BR" } });
  await rodar(lc, "2026-10-05T11:00:40Z");
  assert.equal(lc.pedidos.length, 1);
  assert.deepEqual(lc.pedidos[0].template, { name: "lembrete", language: "pt_BR", variables: ["Remédio"] });
  assert.equal((await linhas())[0].status, "ESPERANDO");
  aberta = true;
  assert.equal(await liberarEsperando(pool), 1);
  await rodar(lc, "2026-10-05T20:00:00Z");
  assert.equal((await linhas())[0].status, "ENVIADO");
}));

test("erro passageiro retenta com espera e desiste em FALHOU; recusa definitiva falha na hora; e ele fica sabendo", { skip }, () => cenario(async ({ pool, criar, rodar, linhas }) => {
  await criar({ date: "2026-10-05", time: "08:00", avisar_min: 0 });
  const fora = lesChats(() => ({ tipo: "TENTE_DE_NOVO", http: 503 }));
  for (let i = 0; i < TENTATIVAS_MAX + 2; i++) {
    await rodar(fora, "2026-10-05T11:01:00Z");
    await pool.query("UPDATE avisos_envios SET proxima_tentativa = NOW()");
  }
  assert.equal(fora.pedidos.length, TENTATIVAS_MAX);
  assert.deepEqual((await linhas()).map((l) => [l.status, l.motivo]), [["FALHOU", "HTTP_503"]]);
  assert.equal((await avisosParaContexto(pool, "t"))[0].entregue, false);

  await criar({ title: "Outro", content: "x", date: "2026-10-05", time: "09:00", avisar_min: 0 });
  const recusa = lesChats(() => ({ tipo: "RECUSADA", http: 401 }));
  await rodar(recusa, "2026-10-05T12:00:10Z");
  assert.equal((await linhas()).at(-1).motivo, "HTTP_401");
}));

test("a Meta recusou depois do aceite: vira FALHOU; virou rascunho: espera e reenvia com chave nova", { skip }, () => cenario(async ({ pool, criar, rodar, linhas }) => {
  await criar({ date: "2026-10-05", time: "08:00", avisar_min: 0 });
  const lc = lesChats();
  await rodar(lc, "2026-10-05T11:00:10Z");
  await pool.query("UPDATE avisos_envios SET concluido_em = NOW() - INTERVAL '2 minutes'");
  lc.statusDe = () => "DRAFT";
  await conferir(pool, lc);
  await liberarEsperando(pool);
  await rodar(lc, "2026-10-05T11:03:00Z");
  assert.equal(lc.mensagens.size, 2);
  await pool.query("UPDATE avisos_envios SET concluido_em = NOW() - INTERVAL '2 minutes'");
  lc.statusDe = () => "FAILED";
  await conferir(pool, lc);
  assert.deepEqual((await linhas()).map((l) => [l.status, l.motivo]), [["FALHOU", "META_RECUSOU"]]);
}));

test("aceita e parada na fila de lá: repete com a MESMA chave, e acaba desistindo", { skip }, () => cenario(async ({ pool, criar, rodar, linhas }) => {
  await criar({ date: "2026-10-05", time: "08:00", avisar_min: 0 });
  const lc = lesChats();
  lc.statusDe = () => "PENDING";
  for (let i = 0; i < TENTATIVAS_MAX + 2; i++) {
    await rodar(lc, "2026-10-05T11:00:10Z");
    await pool.query("UPDATE avisos_envios SET concluido_em = NOW() - INTERVAL '7 minutes' WHERE status = 'ENVIADO'");
    await conferir(pool, lc);
  }
  assert.equal(lc.pedidos.length, TENTATIVAS_MAX);
  assert.equal(lc.mensagens.size, 1);
  assert.deepEqual((await linhas()).map((l) => [l.status, l.motivo]), [["FALHOU", "PARADA_NA_FILA"]]);
}));

test("o resumo da manhã: uma vez por dia, só na faixa da hora, e nada num dia vazio", { skip }, () => cenario(async ({ pool, criar, rodar, linhas }) => {
  await pool.query("UPDATE entries SET deleted_at = NOW()");
  await criar({ date: "2026-10-05", time: "15:00" });
  const lc = lesChats();
  const resumo = { horaDoResumo: "07:30" };
  await rodar(lc, "2026-10-05T10:00:00Z", resumo);
  assert.equal(lc.pedidos.length, 0);
  await rodar(lc, "2026-10-05T10:30:10Z", resumo);
  await rodar(lc, "2026-10-05T10:31:00Z", resumo);
  assert.deepEqual(lc.pedidos.map((p) => p.texto), ["☀️ *Seu dia, 05/10*\n\n*Lembretes e eventos*\n- 15:00 Remédio"]);
  await rodar(lc, "2026-10-06T10:30:10Z", resumo);
  assert.equal(lc.pedidos.length, 1);
  assert.equal((await linhas()).at(-1).motivo, "DIA_VAZIO");
}));

test("pelo agente: lembrete com hora já nasce com aviso; nota com aviso é recusada; e editar tira o aviso", { skip }, () => cenario(async ({ pool }) => {
  const ctx = { db: pool, origem: "whatsapp", turnoId: "t1", comentariosMigrados: true, agora: new Date("2026-10-05T12:00:00Z") };
  const criou = await executeWrite("NovaEntrada", { tipo: "reminder", titulo: "Ana", data: "2026-10-06", hora: "10:00" }, ctx);
  assert.equal(criou.resultado.avisar_min, 0);
  const solto = await executeWrite("NovaEntrada", { tipo: "reminder", titulo: "Pilhas" }, ctx);
  assert.equal(solto.resultado.avisar_min, undefined);
  assert.equal((await executeWrite("NovaEntrada", { tipo: "note", titulo: "x", avisar_min: 5 }, ctx)).codigo, "AVISO_INVALIDO");
  const editou = await executeWrite("EditarEntrada", { entrada_id: criou.resultado.entrada_id, avisar_min: null }, ctx);
  assert.equal(editou.resultado.avisar_min, undefined);
  assert.match(editou.acao.resumo, /aviso → sem valor/);
  const repete = await executeWrite("EditarEntrada", { entrada_id: criou.resultado.entrada_id, repetir: "SEMANAL" }, ctx);
  assert.deepEqual([repete.resultado.avisar_min, repete.resultado.repetir], [0, "SEMANAL"]);
  assert.match(repete.acao.resumo, /repetição → toda semana/);
}));

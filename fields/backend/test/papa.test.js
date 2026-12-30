// O Papa-léguas sem banco: unidades, métricas, medalhas, o leitor do plano colado, a config e a porta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarApp } from "../src/app.js";
import { ErroConfig, carregarConfig } from "../src/config.js";
import { gerarHashSenha } from "../src/auth/sessao.js";
import { assinar } from "../src/integracoes/leschats.js";
import { definirSaida } from "../src/lib/log.js";
import { avaliarConquistas, CONQUISTAS } from "../src/papa/conquistas.js";
import { ESTACOES, TREINO_NOVO, conferirTreino, duracaoEmTexto, intensidadeEmTexto, paraColunas, ritmoEmTexto, segundosDe, validar } from "../src/papa/dominio.js";
import { FERRAMENTAS_CLAUDE } from "../src/papa/ferramentas.js";
import { lerPlano } from "../src/papa/leitorDePlano.js";
import {
  casarSessao, diasSeguidos, evolucaoDeCargas, hyroxCompleto, quadroDeEstacoes, recordes, recordesBatidos, resumoDaSemana, segundaDe, semanasAte, sequenciaDeSemanas, sessoesComStatus, totais, totaisPorModalidade, volumeDe,
} from "../src/papa/metricas.js";

definirSaida(() => {});
let n = 0;
const treino = (data, km, min, extra = {}) => ({ id: `t${++n}`, data, tipo: "LEVE", distancia_m: km && km * 1000, duracao_s: min && min * 60, sessao_id: null, ...extra });
const sessao = (data, km, extra = {}) => ({ id: `s${++n}`, data, tipo: "LEVE", distancia_m: km && km * 1000, duracao_s: null, ...extra });
// 2027-01-11 é uma segunda-feira.
const HOJE = "2027-01-14";

test("unidades: duas partes são minutos e segundos, três têm hora, e a volta é igual", () => {
  assert.deepEqual(["42:30", "1:05:00", "75:00", null].map(segundosDe), [2550, 3900, 4500, null]);
  assert.deepEqual([2550, 3900, 59, null].map(duracaoEmTexto), ["42:30", "1:05:00", "0:59", null]);
  assert.equal(ritmoEmTexto(329.6), "5:30/km");
  assert.deepEqual(paraColunas({ distancia_km: 8.456, duracao: null, tipo: "LEVE" }), { distancia_m: 8456, duracao_s: null, tipo: "LEVE" });
});

test("treino: medida obrigatória, sem futuro, e ritmo de gente", () => {
  const confere = (d) => conferirTreino({ tipo: "LEVE", data: HOJE, ...d }, HOJE).motivo;
  assert.equal(confere({}), "SEM_MEDIDA");
  assert.equal(confere({ distancia_m: 5000, data: "2027-01-15" }), "DATA_FUTURA");
  assert.equal(confere({ distancia_m: 10000, duracao_s: 65 }), "RITMO_IMPLAUSIVEL", "1h05 entendido como 1:05");
  assert.equal(confere({ distancia_m: 10000, duracao_s: 3900 }), undefined);
  assert.equal(confere({ duracao_s: 1800 }), undefined);
  assert.deepEqual(validar(TREINO_NOVO, { data: "2027-02-30", tipo: "LEVE", corredor_id: "x" }).campos, ["data", "corredor_id"]);
});

test("a semana começa na segunda, inclusive quando hoje é domingo e na virada do ano", () => {
  assert.deepEqual(["2027-01-11", HOJE, "2027-01-17", "2027-01-01"].map(segundaDe), ["2027-01-11", "2027-01-11", "2027-01-11", "2026-12-28"]);
});

test("situação da sessão: 90% do alvo já é feita, menos é parcial, e sem treino depende do dia", () => {
  const s = [sessao("2027-01-11", 10), sessao("2027-01-12", 10), sessao("2027-01-13", 10), sessao(HOJE, 10), sessao("2027-01-16", 10),
    sessao("2027-01-12", null, { duracao_s: 3600 })];
  const t = [treino("2027-01-11", 9, 50, { sessao_id: s[0].id }), treino("2027-01-12", 8.9, 50, { sessao_id: s[1].id }), treino("2027-01-12", 5, null, { sessao_id: s[5].id })];
  assert.deepEqual(sessoesComStatus(s, t, HOJE).map((x) => x.status), ["FEITA", "PARCIAL", "PERDIDA", "HOJE", "FUTURA", "FEITA"]);
});

test("casar: no dia vale a mais parecida; fora dele, só a do mesmo tipo ou distância", () => {
  const leve = sessao("2027-01-12", 6);
  const longo = sessao("2027-01-17", 18, { tipo: "LONGO" });
  const forca = sessao("2027-01-12", null, { tipo: "FORCA" });
  const livres = [forca, leve, longo];
  assert.equal(casarSessao(treino("2027-01-12", 6, 36), livres), leve);
  assert.equal(casarSessao(treino("2027-01-12", null, 40, { tipo: "FORCA" }), livres), forca);
  assert.equal(casarSessao(treino("2027-01-16", 17, 100, { tipo: "LONGO" }), livres), longo, "adiantou o longão");
  assert.equal(casarSessao(treino("2027-01-13", 5, 30, { tipo: "REGENERATIVO" }), [longo]), null, "um trote não gasta o longão");
  assert.equal(casarSessao(treino("2027-01-20", 6, 36), livres), null, "outra semana");
});

test("semana: km sem a força, aderência pelo plano e, sem plano, pela meta", () => {
  const s = [sessao("2027-01-05", 5), sessao("2027-01-07", 10)];
  const t = [treino("2027-01-05", 5, 30, { sessao_id: s[0].id }), treino("2027-01-07", 10, 55, { sessao_id: s[1].id }), treino("2027-01-08", 3, 40, { tipo: "FORCA" })];
  const r = resumoDaSemana("2027-01-04", { treinos: t, sessoes: sessoesComStatus(s, t, HOJE) });
  assert.deepEqual([r.treinos, r.distancia_m, r.planejado_m, r.aderencia, r.cumprida, r.perfeita], [3, 15000, 15000, 1, true, true]);
  assert.equal(resumoDaSemana("2027-01-04", { treinos: t, sessoes: [], meta: 3 }).cumprida, true);
  assert.equal(resumoDaSemana("2027-01-04", { treinos: t, sessoes: [], meta: 4 }).cumprida, false);
});

test("sequência: a semana corrente soma quando cumprida e não quebra enquanto não acaba", () => {
  const seq = (...c) => sequenciaDeSemanas(c.map((cumprida) => ({ cumprida })));
  assert.deepEqual(seq(true, true, false), { atual: 2, melhor: 2 });
  assert.deepEqual(seq(true, true, true), { atual: 3, melhor: 3 });
  assert.deepEqual(seq(true, true, false, true, false), { atual: 1, melhor: 2 });
  const semanas = semanasAte(HOJE, { treinos: [treino("2026-12-22", 5, 30)], sessoes: [], meta: 1 });
  assert.deepEqual(semanas.map((s) => s.inicio), ["2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"], "semana vazia também conta");
  assert.equal(diasSeguidos([treino("2027-01-12", 5, 30), treino("2027-01-13", 5, 30)], HOJE), 2, "ontem ainda vale");
  assert.equal(diasSeguidos([treino("2027-01-12", 5, 30)], HOJE), 0);
});

test("recordes: ritmo só de quem correu a distância, força de fora, e a primeira marca não é recorde batido", () => {
  const a = [treino("2027-01-04", 5, 30), treino("2027-01-05", 2, 8), treino("2027-01-06", 30, 60, { tipo: "FORCA" })];
  const antes = recordes(a);
  const valor = (l, c) => l.find((r) => r.codigo === c)?.valor;
  assert.deepEqual(["MAIS_LONGO", "MAIOR_SEMANA", "RITMO_1K", "RITMO_5K", "RITMO_10K"].map((c) => valor(antes, c)), [5000, 7000, 240, 360, undefined]);
  const batidos = recordesBatidos(antes, recordes([...a, treino("2027-01-12", 10, 50)]));
  assert.deepEqual(batidos.map((r) => [r.codigo, r.anterior, r.valor]),
    [["MAIS_LONGO", 5000, 10000], ["MAIOR_SEMANA", 7000, 10000], ["MAIOR_MES", 7000, 17000], ["RITMO_5K", 360, 300]]);
});

test("medalhas: códigos únicos, progresso limitado ao alvo", () => {
  assert.equal(new Set(CONQUISTAS.map((c) => c.codigo)).size, CONQUISTAS.length);
  const treinos = [treino("2027-01-04", 10, 60, { hora: "05:40" }), treino("2027-01-10", 6, 36)];
  const c = Object.fromEntries(avaliarConquistas({
    treinos, totais: totais(treinos), semanas: [], sequencia: { melhor: 4 }, dores: [{ resolvida_em: "2027-01-08" }],
  }).map((x) => [x.codigo, x]));
  assert.deepEqual(["PRIMEIRO_TREINO", "DISTANCIA_10K", "DISTANCIA_21K", "SEQUENCIA_4", "SEQUENCIA_12", "MADRUGADOR", "DE_VOLTA", "PRIMEIRA_PROVA"].map((k) => c[k].ganha),
    [true, true, false, true, false, false, true, false]);
  assert.deepEqual([c.TOTAL_50K.atual, c.DISTANCIA_5K.atual, c.MADRUGADOR.atual], [16000, 5000, 1]);
});

test("plano colado: datas, dias da semana, séries, descanso e o que não deu para ler", () => {
  const { sessoes, ignoradas } = lerPlano(`Semana 1
Terça: 6 km leve a 6:10/km
Quarta: descanso
Quinta-feira - 2 km + 8x400m com 1 min de descanso + 2 km
Domingo: longão 14,5 km
Semana 2
ter 40 min regenerativo
sábado: musculação
Obs: beber água`, "2027-01-13");
  assert.deepEqual(sessoes.map((s) => [s.data, s.tipo, s.distancia_km, s.duracao, s.ritmo]), [
    ["2027-01-12", "LEVE", 6, null, "6:10"], ["2027-01-14", "INTERVALADO", null, null, null], ["2027-01-17", "LONGO", 14.5, null, null],
    ["2027-01-19", "REGENERATIVO", null, "0:40:00", null], ["2027-01-23", "FORCA", null, null, null],
  ]);
  assert.equal(sessoes[1].descricao, "2 km + 8x400m com 1 min de descanso + 2 km");
  assert.deepEqual(ignoradas, ["Obs: beber água"]);
  const datas = lerPlano("28/12 5km\n02/01 10 km\n2027-02-01\tLongo\t18 km\n15/03/27 prova 21 km\n10/01 dentista\n31/02 5 km", "2026-12-28");
  assert.deepEqual(datas.sessoes.map((s) => [s.data, s.tipo]), [["2026-12-28", "LEVE"], ["2027-01-02", "LEVE"], ["2027-02-01", "LONGO"], ["2027-03-15", "PROVA"]]);
  assert.equal(datas.ignoradas.length, 2);
});

const musc = (data, ...ex) => treino(data, null, null, { tipo: "FORCA", exercicios: ex.map(([nome, series, repeticoes, carga_kg]) => ({ nome, series, repeticoes, carga_kg })) });
const circuito = (data, min, tempos = {}, extra = {}) => treino(data, null, min, {
  tipo: "HYROX", estacoes: Object.keys(ESTACOES).map((estacao) => ({ estacao, duracao_s: tempos[estacao] ?? 300 })), ...extra,
});

test("modalidades: a medida mínima, a faixa de cada uma e o que só cabe em um tipo", () => {
  const confere = (d) => conferirTreino({ data: HOJE, ...d }, HOJE);
  const ex = [{ nome: "Supino", series: 3 }];
  assert.equal(confere({ tipo: "FORCA", exercicios: ex }).ok, true, "exercício já é medida");
  assert.equal(confere({ tipo: "BIKE", distancia_m: 40000, duracao_s: 4800 }).ok, true, "30 km/h não é ritmo de corrida");
  assert.equal(confere({ tipo: "LEVE", distancia_m: 40000, duracao_s: 4800 }).motivo, "RITMO_IMPLAUSIVEL");
  assert.equal(confere({ tipo: "NATACAO", distancia_m: 1500, duracao_s: 1800 }).ok, true);
  assert.equal(confere({ tipo: "NATACAO", distancia_m: 15000, duracao_s: 1800 }).motivo, "RITMO_IMPLAUSIVEL", "1500 m gravado como 15 km");
  assert.deepEqual(confere({ tipo: "LEVE", distancia_m: 5000, exercicios: ex }).campos, ["exercicios"]);
  assert.deepEqual(confere({ tipo: "FORCA", exercicios: ex, estacoes: [{ estacao: "REMO" }] }).campos, ["estacoes"]);
  assert.deepEqual([["CORRIDA", 330], ["BIKE", 120], ["NATACAO", 1200], ["FORCA", 330]].map((a) => intensidadeEmTexto(...a)), ["5:30/km", "30 km/h", "2:00/100 m", null]);
  assert.deepEqual(paraColunas({ exercicios: [{ nome: "Prancha", series: 3, repeticoes: null, duracao: "0:01:00" }], estacoes: [] }),
    { exercicios: [{ nome: "Prancha", series: 3, duracao_s: 60 }], estacoes: null });
});

test("modalidades: os km de corrida ficam só de corrida, e todo treino conta para a semana", () => {
  const plano = [sessao("2027-01-04", 5), sessao("2027-01-06", 5), sessao("2027-01-08", 5), sessao("2027-01-10", 5)];
  const t = [treino("2027-01-04", 5, 30, { sessao_id: plano[0].id }), treino("2027-01-05", 40, 80, { tipo: "BIKE" }), treino("2027-01-07", 1.5, 30, { tipo: "NATACAO" }), musc("2027-01-08", ["Supino", 3, 10, 60])];
  const s = resumoDaSemana("2027-01-04", { treinos: t, sessoes: sessoesComStatus(plano, t, HOJE) });
  assert.deepEqual([s.distancia_m, s.planejado_m, s.alvo, s.cumprida, s.aderencia, s.perfeita], [5000, 20000, 4, true, 0.25, false]);
  assert.deepEqual(s.por_modalidade.BIKE, { treinos: 1, distancia_m: 40000, duracao_s: 4800, planejado_m: 0 });
  assert.equal(resumoDaSemana("2027-01-04", { treinos: t.slice(0, 3), sessoes: sessoesComStatus(plano, t, HOJE) }).cumprida, false);
  assert.deepEqual([totais(t).distancia_m, totais(t).treinos], [5000, 4]);
  assert.deepEqual(totaisPorModalidade(t).map((m) => [m.codigo, m.treinos]), [["CORRIDA", 1], ["FORCA", 1], ["BIKE", 1], ["NATACAO", 1], ["HYROX", 0], ["OUTRO", 0]]);
  assert.equal(recordes(t).find((r) => r.codigo === "MAIS_LONGO").valor, 5000);
  assert.equal(casarSessao(treino("2027-01-06", 5, 15, { tipo: "BIKE" }), plano), null, "pedal não cumpre corrida");
});

test("cargas: o mesmo exercício com outra grafia é um só, e a carga maior é recorde", () => {
  const t = [musc("2027-01-04", ["Supino Reto", 3, 10, 60], ["Barra fixa", 4, 8]), musc("2027-01-06", ["supino reto", 3, 10, 60], ["supino reto", 1, 6, 62.5])];
  const [supino, barra] = evolucaoDeCargas(t);
  assert.deepEqual([supino.treinos, supino.melhor.carga_kg, supino.melhor.repeticoes, supino.pontos.map((p) => p.carga_kg)], [2, 62.5, 6, [60, 62.5]]);
  assert.deepEqual([barra.melhor, barra.pontos], [null, []], "sem carga não há recorde de carga");
  assert.deepEqual(t.map(volumeDe), [1800, 2175]);
  assert.deepEqual(recordesBatidos(recordes(t.slice(0, 1)), recordes(t)).map((r) => [r.unidade, r.anterior, r.valor]), [["kg", 60, 62.5]]);
});

test("recordes de bike, natação e Hyrox: cada um no seu sentido, e estação encurtada não vale", () => {
  const antes = [treino("2027-01-04", 20, 60, { tipo: "BIKE" }), treino("2027-01-05", 1, 20, { tipo: "NATACAO" }), circuito("2027-01-06", 90, { REMO: 250 })];
  const depois = [...antes, treino("2027-01-07", 20, 40, { tipo: "BIKE" }), treino("2027-01-08", 1, 18, { tipo: "NATACAO" }), circuito("2027-01-09", 85, { SKIERG: 280 }),
    treino("2027-01-10", null, 10, { tipo: "HYROX", estacoes: [{ estacao: "REMO", distancia_m: 500, duracao_s: 110 }] })];
  assert.deepEqual(recordesBatidos(recordes(antes), recordes(depois)).map((r) => [r.codigo, r.anterior, r.valor]),
    [["BIKE_VELOCIDADE_20K", 20000, 30000], ["NADO_RITMO_400", 120, 108], ["NADO_RITMO_1000", 120, 108], ["HYROX_COMPLETO", 5400, 5100], ["ESTACAO_SKIERG", 300, 280]]);
  assert.deepEqual([hyroxCompleto(depois[5]), hyroxCompleto(depois[6]), hyroxCompleto(circuito(HOJE, 30, {}, { distancia_m: 4000 }))], [true, false, false]);
  const remo = quadroDeEstacoes(depois).find((e) => e.codigo === "REMO");
  assert.deepEqual([remo.vezes, remo.ultima_s, remo.ultima_data], [3, 300, "2027-01-09"]);
  const c = Object.fromEntries(avaliarConquistas({ treinos: depois, totais: totais(depois), sequencia: { melhor: 0 }, dores: [],
    semanas: semanasAte(HOJE, { treinos: depois, sessoes: [] }) }).map((x) => [x.codigo, x]));
  assert.deepEqual(["HYROX_ESTACOES", "HYROX_INTEIRO", "NADO_1K", "BIKE_50K", "FORCA_1", "MULTIESPORTE", "DISTANCIA_5K"].map((k) => c[k].ganha), [true, true, true, false, false, true, false]);
});

test("plano colado: as outras modalidades, com a natação em metros", () => {
  const { sessoes } = lerPlano("seg natação 1.500 m\nter bike 40 km\nqua hyrox: 4x remo e wall balls\nqui yoga 50 min\nsex 6 km leve + alongamento\nsab nadar 800m em 20 min", "2027-01-11");
  assert.deepEqual(sessoes.map((s) => [s.tipo, s.distancia_km, s.duracao]),
    [["NATACAO", 1.5, null], ["BIKE", 40, null], ["HYROX", null, null], ["OUTRO", null, "0:50:00"], ["LEVE", 6, null], ["NATACAO", 0.8, "0:20:00"]]);
});

test("ferramentas: esquemas estritos, e nenhuma aceita dizer de quem são os dados", () => {
  assert.ok(FERRAMENTAS_CLAUDE.length >= 12);
  for (const f of FERRAMENTAS_CLAUDE) {
    assert.equal(f.input_schema.type, "object", f.name);
    assert.equal(f.input_schema.additionalProperties, false, f.name);
    assert.doesNotMatch(JSON.stringify(f.input_schema), /corredor|wa_id/, f.name);
  }
});

const BASE = {
  DATABASE_URL: "postgres://nao-usado", FIELDS_SENHA_HASH: await gerarHashSenha("senha de teste"),
  FIELDS_SEGREDO_SESSAO: "segredo-de-sessao-de-teste-0123456789", FIELDS_API_TOKEN: "token-do-mcp-de-teste-0123456789abcdef", ANTHROPIC_API_KEY: "nao-usada",
};
const SEGREDO = "segredo-do-papa-de-teste-0123456789abc";

test("config: ligado exige segredo próprio, longo e sem espaço; desligado, um segredo torto não derruba", () => {
  const erro = (env) => { try { carregarConfig({ ...BASE, PAPA_HABILITADO: "1", ...env }); } catch (e) { assert.ok(e instanceof ErroConfig); return e; } return null; };
  assert.deepEqual(erro({}).problemas.faltando, ["PAPA_LESCHATS_SEGREDO"]);
  assert.deepEqual(erro({ PAPA_LESCHATS_SEGREDO: "curto" }).problemas.curtas, ["PAPA_LESCHATS_SEGREDO"]);
  assert.match(erro({ PAPA_LESCHATS_SEGREDO: `${SEGREDO} ` }).message, /espaço/);
  const igual = erro({ PAPA_LESCHATS_SEGREDO: SEGREDO, PAT_LESCHATS_SEGREDO: SEGREDO });
  assert.match(igual.message, /igual ao de outro bot/);
  assert.ok(!igual.message.includes(SEGREDO));
  assert.equal(erro({ PAPA_LESCHATS_SEGREDO: SEGREDO }), null);
  assert.equal(carregarConfig({ ...BASE, PAPA_LESCHATS_SEGREDO: "curto" }).papa.segredo, null);
});

async function porta(env, fn) {
  const consultas = [];
  const db = { query: async (sql) => { consultas.push(sql); return { rows: [], rowCount: 0 }; } };
  const app = criarApp({ config: carregarConfig({ ...BASE, ...env }), db, estado: { comentariosMigrados: true } });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  const mandar = async (corpo, { segredo = SEGREDO, desvio = 0, assinatura } = {}) => {
    const ts = String(Math.floor(Date.now() / 1000) + desvio);
    const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api/papa/whatsapp`, {
      method: "POST", body: corpo,
      headers: { "Content-Type": "application/json", "X-LesChats-Timestamp": ts, "X-LesChats-Signature": assinatura ?? assinar(corpo, ts, segredo) },
    });
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  try { await fn(mandar, consultas); } finally { await new Promise((ok) => servidor.close(ok)); }
}

test("a porta: assinatura errada, velha ou de outro bot leva 403 sem tocar no banco; a certa entra", async () => {
  const PAT = "segredo-da-pat-de-teste-0123456789abcdef";
  await porta({ PAPA_HABILITADO: "1", PAPA_LESCHATS_SEGREDO: SEGREDO, PAT_HABILITADO: "1", PAT_LESCHATS_SEGREDO: PAT }, async (mandar, consultas) => {
    for (const o of [{ segredo: PAT }, { desvio: -400 }, { assinatura: `sha256=${"0".repeat(64)}` }, { assinatura: "x" }]) {
      assert.deepEqual(await mandar("{}", o), { status: 403, json: { error: "assinatura_invalida" } });
    }
    assert.equal(consultas.length, 0);
    assert.equal((await mandar(JSON.stringify({ event: "conversation.closed" }))).status, 204, "evento que não é dele: aceito e ignorado");
    assert.equal((await mandar("isto não é json")).json.handoff.reason, "BOT_FAILURE");
  });
});

test("desligado: sem segredo é 503; com segredo, devolve a conversa com handoff", async () => {
  await porta({}, async (mandar) => assert.equal((await mandar("{}")).status, 503));
  await porta({ PAPA_LESCHATS_SEGREDO: SEGREDO }, async (mandar) =>
    assert.equal((await mandar(JSON.stringify({ event: "message.received" }))).json.handoff.reason, "NO_BOT"));
});

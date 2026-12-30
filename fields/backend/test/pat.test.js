// A Pat sem banco: coordenadas, ranking, histórico e a config.
import { test } from "node:test";
import assert from "node:assert/strict";
import { coordenadasDaUrl, lerLocalizacao, linkDoMaps, resolverLinkDoMaps } from "../src/pat/localizacao.js";
import { distanciaKm, ranquear } from "../src/pat/ranking.js";
import { historicoParaApi, locaisCitados } from "../src/pat/agente.js";
import { FERRAMENTAS_CLAUDE } from "../src/pat/ferramentas.js";
import { CUPOM_NOVO, LOCAL_EDICAO, LOCAL_NOVO, beneficioDoCupom } from "../src/pat/dominio.js";
import { carregarConfig } from "../src/config.js";
import { gerarHashSenha } from "../src/auth/sessao.js";
import { definirSaida } from "../src/lib/log.js";

test("lerLocalizacao: com rótulo, sem rótulo, e o que não é coordenada", () => {
  assert.deepEqual(lerLocalizacao("Praça (centro) (-23.55,-46.63)"), { lat: -23.55, lng: -46.63, rotulo: "Praça (centro)" });
  assert.deepEqual(lerLocalizacao("-23.55,-46.63"), { lat: -23.55, lng: -46.63, rotulo: null });
  for (const ruim of ["None,None", "Casa", "", null, "95.0,10.0"]) assert.equal(lerLocalizacao(ruim), null);
});

test("coordenadasDaUrl: o pino ganha do centro da tela", () => {
  const lugar = "https://www.google.com/maps/place/X/@-23.50,-46.60,17z/data=!3m1!4b1!4m6!3d-23.561!4d-46.655";
  assert.deepEqual(coordenadasDaUrl(lugar), { lat: -23.561, lng: -46.655 });
  assert.deepEqual(coordenadasDaUrl("https://www.google.com/maps/@-23.50,-46.60,17z"), { lat: -23.5, lng: -46.6 });
  assert.deepEqual(coordenadasDaUrl("https://maps.google.com/?q=-23.5%2C-46.6&z=1"), { lat: -23.5, lng: -46.6 });
  assert.equal(coordenadasDaUrl("https://maps.google.com/?q=Rua+Augusta,+100"), null);
});

test("resolverLinkDoMaps: segue link curto só dentro do Google", async () => {
  definirSaida(() => {});
  const pedidos = [];
  const redireciona = (para) => async (url) => { pedidos.push(url); return { status: 302, headers: new Headers({ location: para }) }; };
  assert.deepEqual(
    await resolverLinkDoMaps("https://maps.app.goo.gl/abc", { buscar: redireciona("https://www.google.com/maps/place/X/data=!3d-23.5!4d-46.6") }),
    { lat: -23.5, lng: -46.6 }
  );
  pedidos.length = 0;
  assert.equal(await resolverLinkDoMaps("https://maps.app.goo.gl/abc", { buscar: redireciona("http://169.254.169.254/") }), null);
  assert.equal(pedidos.length, 1, "o destino de fora não é visitado");
  for (const ruim of ["https://evil.com/maps", "http://maps.google.com/", "https://google.com.evil.com/", "https://google.com:8443/", "file:///etc/passwd", "x"]) {
    assert.equal(linkDoMaps(ruim), null, ruim);
  }
  definirSaida(null);
});

const base = { tipo: "RESTAURANTE", cidade: "São Paulo", tags: [], restricoes: [], nota: null, avaliacoes: 0, preco_medio: null, tem_cupom: false, lat: null, lng: null };
const L = (nome, extra) => ({ ...base, id: nome, nome, ...extra });
const nomes = (r) => r.locais.map((l) => l.nome);
const CENTRO = { lat: -23.55, lng: -46.63 };

test("distanciaKm: um grau de latitude são ~111 km", () => {
  assert.ok(Math.abs(distanciaKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 }) - 111.2) < 0.1);
});

test("ranquear: o mais perto primeiro, e quem não tem coordenada não ganha distância", () => {
  const r = ranquear([L("longe", { lat: -23.65, lng: -46.7 }), L("sem"), L("perto", { lat: -23.551, lng: -46.631 })], { posicao: CENTRO, ordenar_por: "distancia" });
  assert.deepEqual(nomes(r), ["perto", "longe", "sem"]);
  assert.equal(r.locais[2].distancia_km, null);
});

test("ranquear: restrição e orçamento eliminam e NUNCA são relaxados", () => {
  const locais = [L("churrasco", { preco_medio: 50, nota: 5, avaliacoes: 99 }), L("verde", { restricoes: ["vegano"], preco_medio: 90 })];
  assert.deepEqual(nomes(ranquear(locais, { restricoes: ["vegetariano"] })), ["verde"], "vegano atende vegetariano");
  assert.deepEqual(ranquear(locais, { restricoes: ["vegetariano"], orcamento: 60, cozinha: "x" }), { locais: [], total: 0, relaxou: [] });
});

test("ranquear: sem resultado no bairro, cede o bairro antes da cozinha, e diz", () => {
  const locais = [L("Sushi", { cozinha: "Japonês", bairro: "Centro" }), L("Cantina", { cozinha: "Italiana", bairro: "Pinheiros" })];
  const r = ranquear(locais, { bairro: "pinheiros", cozinha: "comida japonesa" });
  assert.deepEqual([nomes(r), r.relaxou], [["Sushi"], ["bairro"]]);
  const raro = ranquear(locais, { bairro: "Pinheiros", cozinha: "etíope" });
  assert.deepEqual(raro.relaxou, ["bairro", "cozinha"]);
});

test("ranquear: festa que já passou some; a data pedida filtra", () => {
  const f = (nome, data_evento) => L(nome, { tipo: "FESTA", data_evento });
  const locais = [f("ontem", "2026-12-29"), f("hoje", "2026-12-30"), f("reveillon", "2026-12-31")];
  assert.deepEqual(nomes(ranquear(locais, { hoje: "2026-12-30" })).sort(), ["hoje", "reveillon"]);
  assert.deepEqual(nomes(ranquear(locais, { hoje: "2026-12-30", data: "2026-12-31" })), ["reveillon"]);
});

test("ranquear: uma nota 5 sozinha não passa à frente de vinte 4,7", () => {
  assert.deepEqual(nomes(ranquear([L("um", { nota: 5, avaliacoes: 1 }), L("vinte", { nota: 4.7, avaliacoes: 20 })], {})), ["vinte", "um"]);
});

test("historicoParaApi: começa pela pessoa e junta as seguidas", () => {
  const h = historicoParaApi([
    { papel: "PAT", texto: "oi" }, { papel: "USUARIO", texto: "a" }, { papel: "USUARIO", texto: "b" }, { papel: "PAT", texto: "c" },
  ]);
  assert.deepEqual(h.map((m) => [m.role, m.content.map((b) => b.text)]), [["user", ["a", "b"]], ["assistant", ["c"]]]);
});

test("locaisCitados: só os que a resposta nomeia, na ordem dela", () => {
  const vistos = new Map([["1", "Açaí da Praia"], ["2", "Bistrô"], ["3", "Cantina"]]);
  assert.deepEqual(locaisCitados("*Cantina* é ótima; o Acai da Praia também.", vistos), ["3", "1"]);
});

test("validação: URL só https, data real, PATCH sem padrões inventados", () => {
  assert.equal(LOCAL_NOVO.safeParse({ tipo: "BAR", nome: "x", foto_url: "javascript:alert(1)" }).success, false);
  assert.equal(LOCAL_NOVO.safeParse({ tipo: "FESTA", nome: "x", data_evento: "2026-02-31" }).success, false);
  assert.equal(LOCAL_NOVO.safeParse({ tipo: "BAR", nome: "x", deleted_at: "x" }).success, false);
  assert.deepEqual(LOCAL_EDICAO.parse({ bairro: " " }), { bairro: null });
  assert.equal(CUPOM_NOVO.safeParse({ local_id: "1", codigo: "A", tipo: "OUTRO" }).success, false);
  assert.equal(beneficioDoCupom({ tipo: "PERCENTUAL", valor: 15 }), "15% de desconto");
});

test("nenhuma ferramenta aceita identificar outra pessoa", () => {
  for (const f of FERRAMENTAS_CLAUDE) {
    assert.equal(f.input_schema.type, "object");
    assert.equal(f.input_schema.additionalProperties, false, f.name);
    for (const campo of Object.keys(f.input_schema.properties ?? {})) assert.doesNotMatch(campo, /contato|wa_id|telefone|pessoa_id/);
  }
});

test("config: a Pat ligada exige segredo e chave; desligada, nada", async () => {
  const env = {
    DATABASE_URL: "x", FIELDS_SENHA_HASH: await gerarHashSenha("uma senha de teste"), FIELDS_SEGREDO_SESSAO: "s".repeat(40), FIELDS_API_TOKEN: "t".repeat(40),
  };
  assert.equal(carregarConfig(env).pat.habilitado, false);
  assert.throws(() => carregarConfig({ ...env, PAT_HABILITADO: "1" }), /PAT_LESCHATS_SEGREDO, ANTHROPIC_API_KEY/);
  const ligada = { ...env, PAT_HABILITADO: "1", PAT_LESCHATS_SEGREDO: "p".repeat(40), ANTHROPIC_API_KEY: "k" };
  assert.throws(() => carregarConfig({ ...ligada, PAT_LIMITE_DIARIO: "0" }), /PAT_LIMITE_DIARIO/);
  assert.throws(() => carregarConfig({ ...ligada, PAT_URL_PUBLICA: "x.com/a" }), /PAT_URL_PUBLICA/);
  const pat = carregarConfig({ ...ligada, PAT_URL_PUBLICA: "https://x.com/" }).pat;
  assert.deepEqual([pat.modelo, pat.effort, pat.limiteDiario, pat.urlPublica], ["claude-opus-5-5", "low", 60, "https://x.com"]);
});

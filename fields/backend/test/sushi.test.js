// O Sushi-sensei sem banco: a trilha, o texto da lição, o flash card e a config.
import { test } from "node:test";
import assert from "node:assert/strict";
import { carregarConfig } from "../src/config.js";
import { ALTURA, LARGURA, pngDoCartao, quebrar, svgDoCartao } from "../src/sushi/cartao.js";
import { cartaoDaLicao, licaoDeReserva, pedidoDaLicao, textoDaLicao, validarLicao } from "../src/sushi/licao.js";
import { ETAPAS_HIRAGANA, ETAPAS_KATAKANA, KANJI, LICOES_DE_KANA, etapaDe, kanaVistos, resumoDoProgresso } from "../src/sushi/trilha.js";
import { historicoParaApi } from "../src/sushi/agente.js";
import { montarResposta } from "../src/integracoes/leschats.js";
import { criarEnviador } from "../src/integracoes/leschats_envio.js";

const BASE = {
  DATABASE_URL: "postgres://x", FIELDS_SENHA_HASH: "scrypt$16384$8$1$c2FsdHNhbHRzYWx0c2FsdA==$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaA==",
  FIELDS_SEGREDO_SESSAO: "segredo-de-sessao-0123456789abcdef-0123", FIELDS_API_TOKEN: "token-0123456789abcdef-0123456789abcdef",
};
const SUSHI = {
  SUSHI_HABILITADO: "1", SUSHI_LESCHATS_SEGREDO: "segredo-do-sushi-0123456789abcdef-012", ANTHROPIC_API_KEY: "k",
  LESCHATS_API_URL: "https://leschats.example.com", SUSHI_URL_PUBLICA: "https://fields.example.com/",
};
const problemasDe = (env) => { try { carregarConfig({ ...BASE, ...env }); return null; } catch (e) { return e.problemas; } };

test("trilha: boas-vindas, o hiragana e o katakana nas colunas do Tofugu, depois kanji", () => {
  assert.equal(etapaDe(0).fase, "INTRO");
  assert.deepEqual([etapaDe(0).intro.hiragana.kana, etapaDe(0).intro.katakana.kana, etapaDe(0).kanji], ["あ", "ア", "日"]);
  const colunas = (etapas) => etapas.slice(0, 10).map((e) => e.kana.map((c) => c.romaji).join(" "));
  const ESPERADO = [
    "a i u e o", "ka ki ku ke ko", "sa shi su se so", "ta chi tsu te to", "na ni nu ne no", "ha hi fu he ho", "ma mi mu me mo", "ya yu yo",
    "ra ri ru re ro", "wa wo n",
  ];
  assert.deepEqual(colunas(ETAPAS_HIRAGANA), ESPERADO);
  assert.deepEqual(colunas(ETAPAS_KATAKANA), ESPERADO);
  assert.equal(etapaDe(1).fase, "HIRAGANA");
  assert.equal(etapaDe(ETAPAS_HIRAGANA.length).titulo, "o っ pequeno");
  assert.equal(etapaDe(ETAPAS_HIRAGANA.length + 1).fase, "KATAKANA");
  assert.equal(etapaDe(LICOES_DE_KANA - 1).fase, "KATAKANA");
  assert.deepEqual(etapaDe(LICOES_DE_KANA), { fase: "KANJI", kanji: KANJI[LICOES_DE_KANA] });
  assert.equal(etapaDe(KANJI.length).kanji, null, "acabada a lista, quem escolhe o kanji é o modelo");
  assert.throws(() => etapaDe(-1));
});

test("trilha: os 46 básicos de cada alfabeto têm dica, as exceções têm nota, e nenhum kanji se repete", () => {
  for (const etapas of [ETAPAS_HIRAGANA, ETAPAS_KATAKANA]) {
    const basicos = etapas.slice(0, 10).flatMap((e) => e.kana);
    assert.equal(basicos.length, 46);
    assert.equal(new Set(basicos.map((c) => c.kana)).size, 46);
    assert.ok(basicos.every((c) => c.dica.length > 10));
    assert.deepEqual(basicos.filter((c) => c.nota).map((c) => c.romaji), ["shi", "chi", "tsu", "fu", "wo"]);
  }
  assert.equal(new Set(KANJI).size, KANJI.length);
});

test("trilha: as palavras de leitura de cada lição só usam kana já ensinados", () => {
  for (let passo = 1; passo < LICOES_DE_KANA; passo++) {
    const etapa = etapaDe(passo);
    // Os compostos (きゃ) valem pelos seus caracteres; o ー aparece desde a primeira lição de katakana.
    const lidos = new Set([...kanaVistos(passo), ...etapa.kana.map((c) => c.kana)].flatMap((c) => [...c]).concat("ー"));
    for (const w of etapa.palavras) {
      const fora = [...w.japones].filter((c) => !lidos.has(c));
      assert.deepEqual(fora, [], `lição ${passo}: ${w.japones}`);
    }
  }
  assert.deepEqual(kanaVistos(1), []);
  assert.deepEqual(kanaVistos(2), ["あ", "い", "う", "え", "お"]);
});

test("progresso em palavras", () => {
  const r = resumoDoProgresso(3);
  assert.deepEqual([r.proxima_licao, r.hiragana, r.katakana, r.kanji_ja_vistos], ["hiragana: a coluna do S (3 de 14)", "2 de 14 lições", "0 de 13 lições", "日一二"]);
  assert.equal(resumoDoProgresso(LICOES_DE_KANA).fase_da_proxima_licao, "kanji");
  assert.equal(resumoDoProgresso(LICOES_DE_KANA).katakana, "completo");
});

test("texto da lição: a primeira traz um de cada alfabeto; as de kana, a coluna, a leitura, a palavra e o kanji", () => {
  const intro = textoDaLicao({ etapa: etapaDe(0), numero: 1, modelo: licaoDeReserva(etapaDe(0)) });
  for (const trecho of ["*Hiragana* あ (a)", "*Katakana* ア (a)", "*Kanji* 日", "*Palavra do dia*"]) assert.ok(intro.includes(trecho), trecho);

  const etapa = etapaDe(3);
  const t = textoDaLicao({ etapa, numero: 4, modelo: licaoDeReserva(etapa) });
  assert.ok(t.startsWith("*Sushi-sensei · lição 4*\n*Hiragana 3/14: a coluna do S*"));
  assert.ok(t.includes("し *shi*: Um anzol: \"xi, fisguei!\" _Exceção: é shi, não si._"));
  assert.ok(t.includes("*Leia em voz alta*\nしお (shio): sal"));
  assert.ok(t.indexOf("*Palavra do dia*") < t.indexOf("*Kanji do dia*\n三"));

  const dakuten = textoDaLicao({ etapa: etapaDe(11), numero: 12, modelo: licaoDeReserva(etapaDe(11)) });
  assert.ok(dakuten.includes("が ga · ぎ gi"), "sem dica por caractere, os kana vão numa linha");

  const kanji = textoDaLicao({ etapa: etapaDe(LICOES_DE_KANA), numero: LICOES_DE_KANA + 1, modelo: licaoDeReserva(etapaDe(LICOES_DE_KANA)) });
  assert.ok(!kanji.includes("Leia em voz alta") && kanji.includes("*Kanji do dia*"));
  for (let passo = 0; passo <= LICOES_DE_KANA; passo++) {
    const e = etapaDe(passo);
    assert.ok(textoDaLicao({ etapa: e, numero: passo + 1, modelo: licaoDeReserva(e) }).length < 4096, `lição ${passo} cabe numa mensagem`);
  }
});

test("validarLicao: o kanji do dia é o pedido, um só, e não repete quando é o modelo quem escolhe", () => {
  const etapa = etapaDe(2);
  const boa = licaoDeReserva(etapa);
  assert.equal(validarLicao(boa, { etapa }).ok, true);
  assert.match(validarLicao({ ...boa, kanji: { ...boa.kanji, kanji: "山" } }, { etapa }).erro, /kanji do dia é 二/);
  assert.match(validarLicao({ ...boa, kanji: { ...boa.kanji, kanji: "二三" } }, { etapa }).erro, /único caractere/);
  assert.match(validarLicao({ ...boa, palavra: { japones: "ねこ" } }, { etapa }).erro, /palavra\.leitura/);
  const livre = { fase: "KANJI", kanji: null };
  assert.match(validarLicao({ ...boa, kanji: { ...boa.kanji, kanji: "山" } }, { etapa: livre, kanjiEnsinados: ["山"] }).erro, /já foi ensinado/);
  assert.equal(validarLicao({ ...boa, kanji: { ...boa.kanji, kanji: "海" } }, { etapa: livre, kanjiEnsinados: ["山"] }).ok, true);

  const pedido = JSON.parse(pedidoDaLicao({ etapa, kanaVistos: kanaVistos(2), palavrasEnsinadas: ["ねこ"], kanjiEnsinados: ["日", "一"] }));
  assert.deepEqual(pedido, {
    fase: "HIRAGANA", kanji_do_dia: "二", kana_que_o_aluno_le: "あいうえおかきくけこ", palavras_de_leitura_de_hoje: ["き", "こえ", "くうき"],
    palavras_ja_ensinadas: ["ねこ"], kanji_ja_ensinados: "日一",
  });
});

test("flash card: todo passo da trilha vira um PNG do tamanho certo", () => {
  for (let passo = 0; passo <= LICOES_DE_KANA; passo++) {
    const etapa = etapaDe(passo);
    const { cartao, legenda } = cartaoDaLicao({ etapa, modelo: licaoDeReserva(etapa) });
    const png = pngDoCartao(cartao);
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `lição ${passo}`);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [LARGURA, ALTURA]);
    assert.ok(legenda.length <= 1024 && legenda.includes(cartao.destaque));
  }
  assert.equal(cartaoDaLicao({ etapa: etapaDe(0), modelo: licaoDeReserva(etapaDe(0)) }).cartao.destaque, "あ ア 日");
  assert.equal(cartaoDaLicao({ etapa: etapaDe(2), modelo: licaoDeReserva(etapaDe(2)) }).cartao.destaque, "かきくけこ");
  assert.equal(cartaoDaLicao({ etapa: etapaDe(LICOES_DE_KANA), modelo: licaoDeReserva(etapaDe(LICOES_DE_KANA)) }).cartao.tipo, "KANJI");
});

test("flash card: os glifos japoneses são desenhados (a fonte vem junto), e o texto é escapado", () => {
  const base = { tipo: "KANJI", significado: "sol" };
  // Sem a fonte japonesa, 日 e 山 sairiam como o mesmo quadrado vazio, e os dois PNGs seriam iguais.
  assert.notDeepEqual(pngDoCartao({ ...base, destaque: "日" }), pngDoCartao({ ...base, destaque: "山" }));
  assert.ok(pngDoCartao({ ...base, destaque: "日" }).length > 8000);
  const svg = svgDoCartao({ tipo: "PALAVRA", destaque: "<b>", significado: "a & b" });
  assert.ok(svg.includes("&lt;b&gt;") && svg.includes("a &amp; b") && !svg.includes("<b>"));
  assert.throws(() => pngDoCartao({ tipo: "KANJI", destaque: "", significado: "x" }));
  // Kana e kanji contam o dobro de uma letra; o que passa das linhas termina em reticências.
  assert.deepEqual(quebrar("手伝ってくれてありがとうございます。それから", 20), ["手伝ってくれてありが", "とうございます。そ…"]);
  assert.deepEqual(quebrar("uma frase que precisa quebrar", 12, 3), ["uma frase", "que precisa", "quebrar"]);
});

test("histórico para a API: começa pelo aluno, junta papéis seguidos e só leva as 3 últimas imagens", () => {
  const img = (n) => ({ papel: "ALUNO", texto: `foto ${n}`, arquivo: { id: `file_${n}`, bloco: "image" } });
  const msgs = historicoParaApi([
    { papel: "SENSEI", texto: "lição" }, img(1), img(2), { papel: "SENSEI", texto: "ok" }, img(3), img(4), { papel: "ALUNO", texto: "e isto?" },
  ]);
  assert.deepEqual(msgs.map((m) => m.role), ["user", "assistant", "user"]);
  const arquivos = msgs.flatMap((m) => m.content).filter((b) => b.type === "image").map((b) => b.source.file_id);
  assert.deepEqual(arquivos, ["file_2", "file_3", "file_4"]);
  assert.deepEqual(msgs[0].content[0], { type: "text", text: "foto 1" });
  assert.equal(historicoParaApi([img(1)], { comArquivos: false })[0].content.length, 1);
  assert.equal(historicoParaApi([{ papel: "ALUNO", texto: "x", arquivo: { id: "f", bloco: "video" } }])[0].content.length, 1);
});

test("contrato: a resposta leva image junto do texto, e o envio proativo leva text OU image", async () => {
  assert.deepEqual(
    montarResposta({ janelaAberta: true, texto: "veja", imagem: { url: "https://f.example.com/c.png", legenda: "日: sol" } }).corpo,
    { text: "veja", image: { url: "https://f.example.com/c.png", caption: "日: sol" } }
  );
  assert.deepEqual(montarResposta({ janelaAberta: true, texto: "veja" }).corpo, { text: "veja" });
  assert.equal(montarResposta({ janelaAberta: false, imagem: { url: "https://x.example.com/c.png" } }).corpo.image, undefined);

  const corpos = [];
  const fetch = async (_url, req) => { corpos.push(JSON.parse(req.body)); return new Response(JSON.stringify({ id: 7, status: "PENDING" }), { status: 201 }); };
  const enviador = criarEnviador({ apiUrl: "https://leschats.example.com", segredo: "s".repeat(40), fetch });
  await enviador.enviar({ conversationId: "9", botId: "4", chave: "k1", texto: "lição" });
  await enviador.enviar({ conversationId: "9", botId: "4", chave: "k2", texto: "ignorado", imagem: { url: "https://f.example.com/c.png", legenda: "cartão" } });
  assert.deepEqual(corpos, [{ text: "lição" }, { image: { url: "https://f.example.com/c.png", caption: "cartão" } }]);
});

test("config: desligado não exige nada; ligado exige segredo próprio, a URL da Les Chats e o endereço público", () => {
  const padrao = carregarConfig(BASE).sushi;
  assert.deepEqual([padrao.habilitado, padrao.segredo, padrao.horaLicao, padrao.limiteDiario], [false, null, "08:00", 80]);

  const c = carregarConfig({ ...BASE, ...SUSHI }).sushi;
  assert.deepEqual([c.habilitado, c.apiUrl, c.urlPublica, c.effort], [true, "https://leschats.example.com", "https://fields.example.com", "low"]);
  assert.equal(carregarConfig({ ...BASE, ...SUSHI, SUSHI_URL_PUBLICA: "", RAILWAY_PUBLIC_DOMAIN: "fields.up.railway.app" }).sushi.urlPublica, "https://fields.up.railway.app");
  assert.equal(carregarConfig({ ...BASE, ...SUSHI, SUSHI_HORA_LICAO: "07:30" }).sushi.horaLicao, "07:30");

  assert.deepEqual(problemasDe({ SUSHI_HABILITADO: "1" }).faltando, ["SUSHI_LESCHATS_SEGREDO", "ANTHROPIC_API_KEY", "LESCHATS_API_URL", "SUSHI_URL_PUBLICA"]);
  assert.match(problemasDe({ ...SUSHI, PAPA_LESCHATS_SEGREDO: SUSHI.SUSHI_LESCHATS_SEGREDO }).invalidas[0], /igual ao de outro bot/);
  assert.match(problemasDe({ ...SUSHI, SUSHI_URL_PUBLICA: "http://fields.example.com" }).invalidas[0], /SUSHI_URL_PUBLICA/);
  assert.match(problemasDe({ ...SUSHI, SUSHI_HORA_LICAO: "8h" }).invalidas[0], /SUSHI_HORA_LICAO/);
  assert.deepEqual(problemasDe({ ...SUSHI, SUSHI_LESCHATS_SEGREDO: "curto" }).curtas, ["SUSHI_LESCHATS_SEGREDO"]);
});

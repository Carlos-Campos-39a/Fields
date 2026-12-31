// A lição diária: o que o modelo escreve (a palavra e o kanji do dia), o texto que vai ao WhatsApp e o
// flash card. Puro. A parte dos kana NÃO passa pelo modelo: vem pronta da trilha (trilha.js).

import { z } from "zod";
import { CARTAO } from "./cartao.js";

const curto = (max) => z.string().trim().min(1).max(max);

/** O que o modelo entrega por lição. Os limites são os do cartão e os de uma mensagem curta. */
export const LICAO_DO_MODELO = z.object({
  palavra: z.object({
    japones: curto(12).describe("A palavra do dia, como se escreve normalmente."),
    leitura: curto(24).describe("A leitura inteira em hiragana (ou katakana, se a palavra for de katakana)."),
    romaji: curto(40),
    significado: curto(60).describe("Em português do Brasil."),
    exemplo: z.object({ japones: curto(40), romaji: curto(90), traducao: curto(90) }).describe("Uma frase curta e natural com a palavra."),
  }),
  kanji: z.object({
    kanji: curto(2).describe("Um único kanji: o pedido, ou um novo quando nenhum foi pedido."),
    leituras: curto(24).describe("As leituras mais úteis, em kana, separadas por \"、\" (no máximo três)."),
    romaji: curto(40).describe("As mesmas leituras em romaji, separadas por vírgula."),
    significado: curto(60).describe("Em português do Brasil."),
    palavra: z.object({ japones: curto(10), leitura: curto(20), romaji: curto(30), significado: curto(50) })
      .describe("Uma palavra comum que usa o kanji."),
    dica: curto(110).describe("Uma dica visual de memorização, em português, ligando o desenho ao significado."),
  }),
});

export const NOME_DA_FERRAMENTA = "entregar_licao";

export const PROMPT_DA_LICAO = `Você prepara a parte variável da lição diária do Sushi-sensei, um professor de japonês para brasileiros iniciantes. Chame ${NOME_DA_FERRAMENTA} uma única vez, sem texto antes nem depois.

- Palavra do dia: útil no dia a dia, nível iniciante, e que ainda não esteja em "palavras_ja_ensinadas". Se "kana_que_o_aluno_le" vier com caracteres, prefira uma palavra que ele consiga ler inteira só com eles; nunca repita as de "palavras_de_leitura_de_hoje".
- Kanji do dia: se "kanji_do_dia" vier preenchido, é esse, sem trocar. Se vier nulo, escolha um kanji básico e frequente que não esteja em "kanji_ja_ensinados".
- Japonês correto e natural, na forma educada (です/ます) nas frases. Romaji no sistema Hepburn, com vogal longa escrita por extenso (ou, uu, ei).
- Tudo o que não é japonês vai em português do Brasil. A dica do kanji liga o desenho ao significado, em uma frase.`;

/** A mensagem do usuário para o pedido da lição: só dados. */
export function pedidoDaLicao({ etapa, kanaVistos, palavrasEnsinadas, kanjiEnsinados }) {
  return JSON.stringify({
    fase: etapa.fase,
    kanji_do_dia: etapa.kanji,
    kana_que_o_aluno_le: [...kanaVistos, ...(etapa.kana ?? []).map((c) => c.kana)].join(""),
    palavras_de_leitura_de_hoje: (etapa.palavras ?? []).map((w) => w.japones),
    palavras_ja_ensinadas: palavrasEnsinadas,
    kanji_ja_ensinados: kanjiEnsinados.join(""),
  });
}

/** Confere o que o modelo entregou contra o pedido: {ok, valor} | {ok:false, erro} (o erro volta a ele). */
export function validarLicao(entrada, { etapa, kanjiEnsinados = [] }) {
  const r = LICAO_DO_MODELO.safeParse(entrada);
  if (!r.success) return { ok: false, erro: `Campos inválidos: ${[...new Set(r.error.issues.map((i) => i.path.join(".")))].join(", ")}.` };
  const kanji = [...r.data.kanji.kanji];
  if (kanji.length !== 1) return { ok: false, erro: "kanji.kanji tem de ser um único caractere." };
  if (etapa.kanji && kanji[0] !== etapa.kanji) return { ok: false, erro: `O kanji do dia é ${etapa.kanji}.` };
  if (!etapa.kanji && kanjiEnsinados.includes(kanji[0])) return { ok: false, erro: "Esse kanji já foi ensinado. Escolha outro." };
  return { ok: true, valor: r.data };
}

const ROTULO = { HIRAGANA: "Hiragana", KATAKANA: "Katakana" };

function blocoDosKana(etapa) {
  const comDica = etapa.kana.filter((c) => c.dica);
  if (comDica.length === 0) return etapa.kana.map((c) => `${c.kana} ${c.romaji}`).join(" · ");
  return comDica.map((c) => `${c.kana} *${c.romaji}*: ${c.dica}${c.nota ? ` _${c.nota}_` : ""}`).join("\n");
}

function blocoDaPalavra(w) {
  const leitura = w.leitura === w.japones ? w.romaji : `${w.leitura}, ${w.romaji}`;
  return `*Palavra do dia*\n${w.japones} (${leitura}): ${w.significado}\n${w.exemplo.japones}\n_${w.exemplo.romaji}_\n${w.exemplo.traducao}`;
}

function blocoDoKanji(c) {
  return `*Kanji do dia*\n${c.kanji} · ${c.leituras} (${c.romaji}): ${c.significado}\n` +
    `Exemplo: ${c.palavra.japones} (${c.palavra.leitura}, ${c.palavra.romaji}): ${c.palavra.significado}\nDica: ${c.dica}`;
}

/** O texto da lição, no formato do WhatsApp. `numero` é a contagem para a pessoa (a primeira é 1). */
export function textoDaLicao({ etapa, numero, modelo }) {
  const partes = [];
  if (etapa.fase === "INTRO") {
    const { hiragana, katakana } = etapa.intro;
    partes.push(
      `*Sushi-sensei · lição ${numero}*\nようこそ! (youkoso, bem-vindo!) O japonês usa três escritas ao mesmo tempo. Hoje, uma amostra de cada:`,
      `*Hiragana* ${hiragana.kana} (${hiragana.romaji})\nÉ a base: 46 sinais, um para cada som. Com ele se escreve qualquer palavra japonesa. ${hiragana.dica}`,
      `*Katakana* ${katakana.kana} (${katakana.romaji})\nOs mesmos sons, com traços retos. Serve para palavras estrangeiras, como コーヒー (koohii, café). ${katakana.dica}`,
      `*Kanji* ${modelo.kanji.kanji} (${modelo.kanji.romaji}): ${modelo.kanji.significado}\nCada kanji carrega um significado, e não só um som. São milhares, mas um por dia chega longe. ${modelo.kanji.dica}`,
      blocoDaPalavra(modelo.palavra),
      "A partir de amanhã: uma coluna do hiragana por dia, depois o katakana, e todo dia uma palavra, um kanji e um flash card. Dúvida, é só perguntar. Pode mandar foto também.",
    );
    return partes.join("\n\n");
  }
  if (etapa.fase === "KANJI") {
    partes.push(`*Sushi-sensei · lição ${numero}*`, blocoDoKanji(modelo.kanji), blocoDaPalavra(modelo.palavra));
    return partes.join("\n\n");
  }
  partes.push(
    `*Sushi-sensei · lição ${numero}*\n*${ROTULO[etapa.fase]} ${etapa.numero}/${etapa.de}: ${etapa.titulo}*\n${etapa.explicacao}`,
    blocoDosKana(etapa),
    `*Leia em voz alta*\n${etapa.palavras.map((w) => `${w.japones} (${w.romaji}): ${w.significado}`).join("\n")}`,
    blocoDaPalavra(modelo.palavra),
    blocoDoKanji(modelo.kanji),
  );
  return partes.join("\n\n");
}

/** O flash card do dia: {cartao, legenda}. Nos kana, a coluna (ou a regra); depois, o kanji. */
export function cartaoDaLicao({ etapa, modelo }) {
  const w = modelo.palavra;
  const c = modelo.kanji;
  let cartao;
  if (etapa.fase === "INTRO") {
    cartao = {
      tipo: "INTRO", destaque: `${etapa.intro.hiragana.kana} ${etapa.intro.katakana.kana} ${c.kanji}`, romaji: "hiragana · katakana · kanji",
      significado: "as três escritas do japonês", exemplo: { japones: w.exemplo.japones, romaji: w.exemplo.romaji, traducao: w.exemplo.traducao },
    };
  } else if (etapa.fase === "KANJI") {
    cartao = {
      tipo: "KANJI", destaque: c.kanji, leitura: c.leituras, romaji: c.romaji, significado: c.significado,
      exemplo: { japones: `${c.palavra.japones}（${c.palavra.leitura}）`, romaji: c.palavra.romaji, traducao: c.palavra.significado }, dica: c.dica,
    };
  } else {
    const treino = etapa.palavras[0];
    const base = { tipo: etapa.fase, exemplo: { japones: treino.japones, romaji: treino.romaji, traducao: treino.significado } };
    cartao = etapa.resumo
      ? { ...base, destaque: etapa.resumo.japones, romaji: etapa.resumo.romaji, significado: etapa.resumo.significado }
      : { ...base, destaque: etapa.kana.map((x) => x.kana).join(""), romaji: etapa.kana.map((x) => x.romaji).join(" · "), significado: etapa.titulo };
  }
  cartao = CARTAO.parse(cartao);
  return { cartao, legenda: `Flash card de hoje: ${cartao.destaque} (${cartao.significado})` };
}

/** Só com o modelo de roteiro do dev (sem chave): uma lição fixa, para o caminho inteiro rodar. */
export function licaoDeReserva(etapa) {
  return {
    palavra: {
      japones: "ねこ", leitura: "ねこ", romaji: "neko", significado: "gato",
      exemplo: { japones: "ねこがすきです。", romaji: "Neko ga suki desu.", traducao: "Eu gosto de gatos." },
    },
    kanji: {
      kanji: etapa.kanji ?? "日", leituras: "にち、ひ", romaji: "nichi, hi", significado: "sol, dia (lição de teste)",
      palavra: { japones: "日本", leitura: "にほん", romaji: "nihon", significado: "Japão" }, dica: "Uma janela por onde entra o sol.",
    },
  };
}

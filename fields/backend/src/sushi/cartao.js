// O flash card do Sushi-sensei: um SVG montado por código e convertido em PNG. Sem modelo de imagem:
// o que está escrito no cartão é exatamente o dado da lição, e o japonês sai sempre legível.
//
// A fonte é a Noto Sans JP (OFL), que vem como dependência: o resvg não usa as fontes do sistema aqui
// (`loadSystemFonts: false`), então o cartão sai igual na máquina de quem desenvolve e no Railway, que
// não tem fonte japonesa nenhuma.

import { createRequire } from "node:module";
import { z } from "zod";
import { Resvg } from "@resvg/resvg-js";

const require = createRequire(import.meta.url);
const FONTES = [
  require.resolve("@expo-google-fonts/noto-sans-jp/400Regular/NotoSansJP_400Regular.ttf"),
  require.resolve("@expo-google-fonts/noto-sans-jp/700Bold/NotoSansJP_700Bold.ttf"),
];

export const LARGURA = 1000;
export const ALTURA = 1250;
export const TIPOS_DE_CARTAO = Object.freeze(["HIRAGANA", "KATAKANA", "KANJI", "PALAVRA", "INTRO"]);
const ROTULO = Object.freeze({ HIRAGANA: "ひらがな · hiragana", KATAKANA: "カタカナ · katakana", KANJI: "漢字 · kanji", PALAVRA: "ことば · palavra", INTRO: "にほんご · japonês" });

const curto = (max) => z.string().trim().min(1).max(max);
/** O que cabe num cartão. Os limites são os do desenho: passar deles corta texto na imagem. */
export const CARTAO = z.object({
  tipo: z.enum(TIPOS_DE_CARTAO),
  destaque: curto(10).describe("O que se estuda, em japonês: um kana, um kanji ou uma palavra curta."),
  leitura: curto(24).nullish().describe("A leitura em kana (para kanji e palavras com kanji)."),
  romaji: curto(40).nullish(),
  significado: curto(60).describe("Em português."),
  exemplo: z.object({
    japones: curto(40),
    romaji: curto(90).nullish(),
    traducao: curto(90),
  }).nullish().describe("Uma frase curta de exemplo."),
  dica: curto(110).nullish().describe("Uma dica de memorização, em português."),
});

const escapar = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// Largura aproximada, em "meias larguras": kana e kanji ocupam o dobro de uma letra latina.
const largo = (c) => /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/.test(c);
const medida = (s) => [...s].reduce((n, c) => n + (largo(c) ? 2 : 1), 0);

/** Quebra em linhas de até `max` meias larguras: por palavra, e por caractere onde não há espaço (japonês). */
export function quebrar(texto, max, linhasMax = 2) {
  const linhas = [];
  let atual = "";
  const fechar = () => { if (atual.trim()) linhas.push(atual.trim()); atual = ""; };
  for (const palavra of String(texto).split(/(\s+)/)) {
    if (medida(atual + palavra) <= max) { atual += palavra; continue; }
    if (medida(palavra) <= max) { fechar(); atual = palavra.trimStart(); continue; }
    for (const c of palavra) {
      if (medida(atual + c) > max) fechar();
      atual += c;
    }
  }
  fechar();
  if (linhas.length <= linhasMax) return linhas;
  const cortadas = linhas.slice(0, linhasMax);
  cortadas[linhasMax - 1] = `${[...cortadas[linhasMax - 1]].slice(0, -1).join("")}…`;
  return cortadas;
}

const texto = (linhas, { x = LARGURA / 2, y, tamanho, cor, peso = 400, passo = 1.35 }) => linhas.map((l, i) =>
  `<text x="${x}" y="${Math.round(y + i * tamanho * passo)}" font-size="${tamanho}" font-weight="${peso}" fill="${cor}" text-anchor="middle">${escapar(l)}</text>`
).join("");

/** O SVG do cartão. Puro: o mesmo dado dá sempre o mesmo desenho. */
export function svgDoCartao(dado) {
  const c = CARTAO.parse(dado);
  const m = medida(c.destaque);
  // Um caractere enche o cartão; uma palavra encolhe até caber na largura útil (840).
  const tamanho = Math.min(420, Math.floor(840 / (m / 2)));
  const baseDestaque = 150 + 40 + tamanho * 0.86 + (420 - tamanho) * 0.4;
  const leitura = [c.leitura, c.romaji].filter(Boolean).join("  ·  ");
  let y = 690;
  const partes = [];
  if (leitura) { partes.push(texto(quebrar(leitura, 46, 1), { y, tamanho: 44, cor: "#b3402e", peso: 700 })); y += 78; }
  const significado = quebrar(c.significado, 34, 2);
  partes.push(texto(significado, { y, tamanho: 54, cor: "#1f2a37", peso: 700 }));
  y += significado.length * 73 + 22;
  if (c.exemplo) {
    partes.push(`<line x1="120" y1="${y - 36}" x2="${LARGURA - 120}" y2="${y - 36}" stroke="#e3d8c6" stroke-width="3"/>`);
    y += 34;
    const jp = quebrar(c.exemplo.japones, 40, 2);
    partes.push(texto(jp, { y, tamanho: 46, cor: "#1f2a37" }));
    y += jp.length * 62 + 4;
    if (c.exemplo.romaji) {
      const r = quebrar(c.exemplo.romaji, 62, 2);
      partes.push(texto(r, { y, tamanho: 30, cor: "#7a6f60" }));
      y += r.length * 41 + 6;
    }
    const t = quebrar(c.exemplo.traducao, 56, 2);
    partes.push(texto(t, { y, tamanho: 34, cor: "#3d4852" }));
    y += t.length * 46;
  }
  const dica = c.dica && y < ALTURA - 190 ? texto(quebrar(`Dica: ${c.dica}`, 62, 2), { y: ALTURA - 150, tamanho: 30, cor: "#7a6f60" }) : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${LARGURA}" height="${ALTURA}" viewBox="0 0 ${LARGURA} ${ALTURA}" font-family="Noto Sans JP">
<rect width="${LARGURA}" height="${ALTURA}" fill="#f3ebdd"/>
<rect x="40" y="40" width="${LARGURA - 80}" height="${ALTURA - 80}" rx="44" fill="#fffdf8" stroke="#e3d8c6" stroke-width="3"/>
<path d="M40 84a44 44 0 0 1 44-44h832a44 44 0 0 1 44 44v66H40z" fill="#b3402e"/>
<text x="90" y="112" font-size="34" font-weight="700" fill="#fffdf8">Sushi-sensei</text>
<text x="${LARGURA - 90}" y="112" font-size="32" fill="#fffdf8" text-anchor="end">${escapar(ROTULO[c.tipo])}</text>
<text x="${LARGURA / 2}" y="${Math.round(baseDestaque)}" font-size="${tamanho}" font-weight="700" fill="#1f2a37" text-anchor="middle">${escapar(c.destaque)}</text>
${partes.join("\n")}
${dica}
<circle cx="${LARGURA / 2}" cy="${ALTURA - 82}" r="9" fill="#b3402e"/>
</svg>`;
}

/** O PNG do cartão (Buffer). Lança se o dado não cabe no schema. */
export function pngDoCartao(dado) {
  const svg = svgDoCartao(dado);
  const resvg = new Resvg(svg, {
    font: { fontFiles: FONTES, loadSystemFonts: false, defaultFontFamily: "Noto Sans JP" },
    fitTo: { mode: "width", value: LARGURA },
  });
  return resvg.render().asPng();
}

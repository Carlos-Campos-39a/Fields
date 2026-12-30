// A busca por palavras, a parte pura: termos, grafias e o trecho em volta do achado. O SQL é conferido
// contra o Postgres em agente_integracao.test.js.

import { test } from "node:test";
import assert from "node:assert/strict";
import { TERMOS_MAX, termosDaBusca } from "../src/lib/texto.js";
import { trechoEmVolta } from "../src/servicos/procura.js";

test("termosDaBusca: tira ligação e pontuação, normaliza, e dá as grafias de singular e plural", () => {
  assert.deepEqual(termosDaBusca("Qual é a senha do Wi-Fi?"), [["senha"], ["wi"], ["fi"]]);
  assert.deepEqual(termosDaBusca("reuniões"), [["reunioes", "reuniao"]]);
  assert.deepEqual(termosDaBusca("Reunião"), [["reuniao", "reunioes"]]);
  assert.deepEqual(termosDaBusca("senhas"), [["senhas", "senha"]]);
  assert.deepEqual(termosDaBusca("mês"), [["mes"]], "curta demais para perder o s");
  assert.deepEqual(termosDaBusca("ana Ana ANA"), [["ana"]]);
  assert.deepEqual(termosDaBusca("ありがとう"), [["ありがとう"]], "o が não se separa do sinal sonoro");
});

test("termosDaBusca: só palavras de ligação valem elas mesmas; sem palavra, vazio; e há teto", () => {
  assert.deepEqual(termosDaBusca("quem é"), [["quem"], ["e"]]);
  for (const nada of ["", "  ", "%_%", "?!", null, undefined]) assert.deepEqual(termosDaBusca(nada), []);
  assert.equal(termosDaBusca(Array.from({ length: 40 }, (_, i) => `p${i}`).join(" ")).length, TERMOS_MAX);
});

test("trechoEmVolta: o achado no fim de uma nota longa aparece no trecho, com acento e emoji no caminho", () => {
  const longa = `${"café 🙂 ".repeat(100)}o código do portão é 4821 ${"fim ".repeat(100)}`;
  const t = trechoEmVolta(longa, termosDaBusca("codigo portao"));
  assert.ok(t.includes("o código do portão é 4821"), t);
  assert.ok(t.startsWith("…") && t.endsWith("…") && t.length <= 242);
  assert.equal(trechoEmVolta("curta", [["x"]]), "curta");
  assert.ok(trechoEmVolta(longa, [["naotem"]]).startsWith("café"), "sem achado no corpo, o começo");
});

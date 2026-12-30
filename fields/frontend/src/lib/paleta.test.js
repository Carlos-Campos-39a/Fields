import { describe, expect, it } from "vitest";
import { filtrarComandos } from "./paleta.js";

const COMANDOS = [
  { id: "agenda", rotulo: "Agenda", termos: "reuniões semana" },
  { id: "nova", rotulo: "Nova nota", termos: "criar lembrete" },
  { id: "sair", rotulo: "Sair" },
];
const ids = (busca) => filtrarComandos(COMANDOS, busca).map((c) => c.id);

describe("filtrarComandos", () => {
  it.each([
    ["", ["agenda", "nova", "sair"]],
    ["  ", ["agenda", "nova", "sair"]],
    ["AGE", ["agenda"]],
    ["reuniao", []],
    ["reunioes", ["agenda"]], // sem acento
    ["nota nova", ["nova"]], // em qualquer ordem
    ["ota", []], // só começo de palavra
    ["nova sair", []],
  ])("%j → %j", (busca, esperado) => {
    expect(ids(busca)).toEqual(esperado);
  });
});

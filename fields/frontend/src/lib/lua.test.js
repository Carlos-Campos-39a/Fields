import { describe, expect, it } from "vitest";
import { contornoIluminado, faseDaLua, nomeDaFase } from "./lua.js";

const em = (iso) => faseDaLua(new Date(iso));

describe("faseDaLua", () => {
  // Datas de eclipse: o solar é sempre lua nova, e o lunar, sempre lua cheia.
  it.each([
    ["2024-04-08T18:20:00Z", "Lua nova"],
    ["2026-08-12T17:37:00Z", "Lua nova"],
    ["2025-03-14T06:55:00Z", "Lua cheia"],
    ["2026-03-03T11:38:00Z", "Lua cheia"],
    ["1999-08-11T11:03:00Z", "Lua nova"], // antes da referência
  ])("%s → %s", (iso, nome) => {
    expect(nomeDaFase(em(iso))).toBe(nome);
  });

  it("fica sempre em [0, 1)", () => {
    for (let d = 0; d < 60; d++) {
      const f = faseDaLua(new Date(Date.UTC(1999, 11, 1 + d)));
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
    }
  });
});

describe("contornoIluminado", () => {
  it("no sul, a crescente acende pela esquerda e a minguante fica com a direita", () => {
    expect(contornoIluminado(0.1, 10)).toMatch(/^M0 -10A10 10 0 0 0 0 10A\S+ 10 0 0 1 /);
    expect(contornoIluminado(0.4, 10)).toMatch(/^M0 -10A10 10 0 0 0 0 10A\S+ 10 0 0 0 /);
    expect(contornoIluminado(0.6, 10)).toMatch(/^M0 -10A10 10 0 0 1 0 10A\S+ 10 0 0 1 /);
    expect(contornoIluminado(0.9, 10)).toMatch(/^M0 -10A10 10 0 0 1 0 10A\S+ 10 0 0 0 /);
  });
});

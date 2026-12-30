import { describe, expect, it } from "vitest";
import { alvo, comemorar, dataCurta, detalhe, km, mudancas, quando, ritmoDoTreino, segundaDe, tempo, treinoParaForm } from "./formato.js";

describe("medidas", () => {
  it("distância com vírgula, tempo e ritmo", () => {
    expect([8200, 8250, 14560, 123456, null].map(km)).toEqual(["8,2", "8,25", "14,6", "123", "0"]);
    expect([2550, 3900, null].map(tempo)).toEqual(["42:30", "1:05:00", ""]);
    expect(ritmoDoTreino({ distancia_m: 8200, duracao_s: 2580 })).toBe("5:15/km");
    expect(ritmoDoTreino({ distancia_m: null, duracao_s: 2580 })).toBe("");
    expect(alvo({ distancia_m: 8000, ritmo_s: 320 })).toBe("8 km a 5:20/km");
    expect(alvo({ duracao_s: 2400 })).toBe("40:00");
    expect(alvo({})).toBe("");
    expect(["8 km leve a 6:10/km", "Longão 14 km", "8x400m com 1 min de pausa", "6 km leve + educativos", null].map((descricao) => detalhe({ descricao })))
      .toEqual(["", "", "8x400m com 1 min de pausa", "6 km leve + educativos", ""]);
  });
});

describe("datas", () => {
  it("são de calendário, sem fuso", () => {
    expect(dataCurta("2027-01-12")).toBe("ter, 12/01");
    expect([segundaDe("2027-01-17"), segundaDe("2027-01-11")]).toEqual(["2027-01-11", "2027-01-11"]);
    expect(["2027-01-01", "2027-01-02", "2026-12-31", "2027-01-05"].map((d) => quando(d, "2027-01-01"))).toEqual(["hoje", "amanhã", "ontem", "ter, 05/01"]);
  });
});

describe("formulário", () => {
  it("manda só o que mudou, sem confundir 8,2 com 8.2", () => {
    const antes = treinoParaForm({ data: "2027-01-12", distancia_m: 8200, duracao_s: 2580, sessao_id: null, sensacao: null });
    expect(mudancas(antes, { data: "2027-01-12", distancia_km: 8.2, duracao: "43:00", sessao_id: null, sensacao: "leve" })).toEqual({ sensacao: "leve" });
    expect(mudancas(antes, { duracao: null })).toEqual({ duracao: null });
  });

  it("comemora medalha e recorde, e sem nada só confirma", () => {
    expect(comemorar({ conquistas: [], recordes: [] })).toBe("Treino salvo.");
    expect(comemorar({ conquistas: [{ nome: "Largada" }], recordes: [{ rotulo: "Corrida mais longa", unidade: "m", valor: 10000 }] }))
      .toBe("Medalha nova: Largada. Recorde: corrida mais longa, 10 km.");
  });
});

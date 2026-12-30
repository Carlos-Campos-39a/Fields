import { describe, expect, it } from "vitest";
import { alvo, comemorar, dataCurta, detalhe, exerciciosEmTexto, juntarEstacoes, km, lerExercicios, medidasDoTreino, mudancas, nomeDoTreino, quando, ritmoDoTreino, segundaDe, semMetros, tempo, treinoParaForm, valorDoRecorde } from "./formato.js";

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

describe("modalidades", () => {
  it("cada treino se resume na medida dele", () => {
    const m = (t) => medidasDoTreino(t).join(" | ");
    expect(m({ tipo: "BIKE", distancia_m: 40000, duracao_s: 5400 })).toBe("40 km | 1:30:00 · 26,7 km/h");
    expect(m({ tipo: "NATACAO", distancia_m: 1500, duracao_s: 1800 })).toBe("1.500 m | 30:00 · 2:00/100 m");
    expect(m({ tipo: "FORCA", exercicios: [{ nome: "Supino" }, { nome: "supino" }, { nome: "Remada" }], volume_kg: 2175 })).toBe("2 exercícios | 2.175 kg");
    expect(m({ tipo: "HYROX", distancia_m: 8000, duracao_s: 5400, estacoes: [{ estacao: "REMO" }] })).toBe("1:30:00 | 1 estação");
    expect(m({ tipo: "OUTRO", duracao_s: 3000 })).toBe("50:00 | ");
    expect([{ tipo: "OUTRO", atividade: "Yoga" }, { tipo: "FORCA", atividade: "peito" }, { tipo: "LONGO" }].map(nomeDoTreino)).toEqual(["Yoga", "Musculação, peito", "Longo"]);
    expect(alvo({ tipo: "NATACAO", distancia_m: 1500, ritmo_s: 115 })).toBe("1.500 m a 1:55/100 m");
    expect([["NATACAO", "m", 1500], ["BIKE", "m_h", 28400], ["FORCA", "kg", 62.5], ["HYROX", "s", 5100]].map(([modalidade, unidade, valor]) => valorDoRecorde({ modalidade, unidade, valor })))
      .toEqual(["1.500 m", "28,4 km/h", "62,5 kg", "1:25:00"]);
  });

  it("exercícios: vão e voltam iguais, e linha que não se entende fica à vista", () => {
    const itens = [{ nome: "Supino reto", series: 3, repeticoes: 10, carga_kg: 60 }, { nome: "Supino reto", series: 1, repeticoes: 6, carga_kg: 62.5 },
      { nome: "Prancha", series: 3, duracao_s: 60 }, { nome: "Barra fixa", series: 4, repeticoes: 8 }, { nome: "Leg press 45", series: 4 }];
    const texto = exerciciosEmTexto(itens);
    expect(texto).toBe("Supino reto 3x10 60 kg, 1x6 62,5 kg\nPrancha 3x1:00\nBarra fixa 4x8\nLeg press 45 4 séries");
    const lidos = lerExercicios(texto);
    expect(lidos.ruins).toEqual([]);
    expect(lidos.itens.map(({ duracao, ...e }) => (duracao ? { ...e, duracao_s: 60 } : e))).toEqual(itens);
    expect(lerExercicios("agachamento: 3 x 12 com 80kg\nprancha 2x45s").itens).toEqual([{ nome: "agachamento", series: 3, repeticoes: 12, carga_kg: 80 }, { nome: "prancha", series: 2, duracao: "0:45" }]);
    expect(lerExercicios("supino pesado\n3x10 60kg\nremada 3x10 até falhar\n\nrosca 3x10").ruins).toEqual(["supino pesado", "3x10 60kg", "remada 3x10 até falhar"]);
  });

  it("natação em metros vira km, e editar um tempo do Hyrox não perde o resto", () => {
    expect(semMetros({ tipo: "NATACAO", distancia_metros: 1500, distancia_km: null })).toEqual({ tipo: "NATACAO", distancia_km: 1.5 });
    expect(semMetros({ tipo: "BIKE", distancia_metros: null, distancia_km: 40 })).toEqual({ tipo: "BIKE", distancia_km: 40 });
    const atuais = [{ estacao: "CORRIDA", duracao_s: 300, distancia_m: 1000 }, { estacao: "SLED_PUSH", duracao_s: 200, carga_kg: 152 }];
    expect(juntarEstacoes(atuais, { SLED_PUSH: "3:00", REMO: "4:10" })).toEqual([
      { estacao: "CORRIDA", distancia_m: 1000, duracao: "5:00" }, { estacao: "SLED_PUSH", carga_kg: 152, duracao: "3:00" }, { estacao: "REMO", duracao: "4:10" }]);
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

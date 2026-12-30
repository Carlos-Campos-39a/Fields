import { describe, expect, it } from "vitest";
import { dataCurta, descrever, quando, telefone } from "./formato.js";

describe("formato da Pat", () => {
  it("telefone brasileiro, com e sem o nono dígito, e estrangeiro", () => {
    expect(telefone("5511999998888")).toBe("+55 11 99999-8888");
    expect(telefone("551133334444")).toBe("+55 11 3333-4444");
    expect(telefone("351912345678")).toBe("+351912345678");
  });

  it("a data de calendário não anda um dia por causa do fuso", () => {
    expect(dataCurta("2026-12-31")).toMatch(/^31 de dez/);
    expect(dataCurta(null)).toBe("");
  });

  it("quando", () => {
    const agora = Date.parse("2026-12-30T12:00:00Z");
    expect(quando("2026-12-30T11:59:40Z", agora)).toBe("agora");
    expect(quando("2026-12-30T11:15:00Z", agora)).toBe("há 45 min");
    expect(quando("2026-12-30T07:00:00Z", agora)).toBe("há 5 h");
  });

  it("descreve a busca pelo que foi pedido", () => {
    const d = { cozinha: "japonesa", bairro: "Pinheiros", orcamento_por_pessoa: 80, restricoes: ["sem gluten"], total: 0 };
    expect(descrever({ tipo: "BUSCA", dados: d }).texto).toBe("Buscou japonesa em Pinheiros, até R$ 80, sem glúten (sem resultado)");
    expect(descrever({ tipo: "BUSCA", dados: { total: 3 } }).texto).toBe("Buscou lugares");
    expect(descrever({ tipo: "CUPOM", local_nome: "X", cupom: { codigo: "PAT10" } }).texto).toBe("Pegou o cupom PAT10 de X");
  });
});

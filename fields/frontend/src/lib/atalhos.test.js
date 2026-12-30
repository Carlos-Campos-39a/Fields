import { describe, expect, it } from "vitest";
import { acaoDoTeclado, ehMac, listaDeAtalhos, rotuloDoAtalho } from "./atalhos.js";
import { VIEWS } from "./useHashRoute.js";

describe("acaoDoTeclado", () => {
  it.each([
    [{ key: "k", ctrlKey: true }, "paleta"],
    [{ key: "K", metaKey: true }, "paleta"], // Caps Lock
    [{ key: "k", ctrlKey: true, shiftKey: true }, null],
    [{ key: "k", ctrlKey: true, altKey: true }, null],
    [{ key: "k", ctrlKey: true, repeat: true }, null], // tecla segurada
    [{ key: "k", ctrlKey: true, isComposing: true }, null], // IME
    [{ key: "c", ctrlKey: true }, null], // copiar continua sendo copiar
    [{ key: "1", metaKey: true }, null], // a aba 1 do navegador
    [{ key: "/" }, "paleta"],
    [{ key: "?", shiftKey: true }, "ajuda"],
    [{ key: "n" }, "nova"],
    [{ key: "N", shiftKey: true }, null],
    [{ key: "v" }, "voltar"],
    [{ key: "1" }, "home"],
    [{ key: "5" }, "agenda"],
    [{ key: "6" }, "pat"],
    [{ key: "7" }, "papa"],
    [{ key: "8" }, null],
    [{ key: "constructor" }, null],
    [{}, null],
    [null, null],
  ])("%j → %s", (evento, esperado) => {
    expect(acaoDoTeclado(evento)).toBe(esperado);
  });

  it("escrevendo num campo, só o ⌘K vale", () => {
    expect(acaoDoTeclado({ key: "n" }, { emCampo: true })).toBeNull();
    expect(acaoDoTeclado({ key: "?", shiftKey: true }, { emCampo: true })).toBeNull();
    expect(acaoDoTeclado({ key: "k", ctrlKey: true }, { emCampo: true })).toBe("paleta");
  });

  it("os números levam a vistas que existem", () => {
    for (const n of "1234567") expect(VIEWS).toContain(acaoDoTeclado({ key: n }));
  });

  it("toda tecla da ajuda faz alguma coisa, sem repetir", () => {
    const teclas = listaDeAtalhos({}).flatMap((g) => g.itens).flatMap((i) => i.teclas).filter((t) => t !== "Ctrl+K");
    for (const t of teclas) expect(acaoDoTeclado({ key: t }), t).not.toBeNull();
    expect(new Set(teclas).size).toBe(teclas.length);
  });
});

describe("rótulo do atalho", () => {
  it.each([
    [{ userAgentData: { platform: "macOS" } }, true, "⌘K"],
    [{ platform: "MacIntel" }, true, "⌘K"],
    [{ platform: "iPad" }, true, "⌘K"],
    [{ userAgentData: { platform: "Windows" }, platform: "Win32" }, false, "Ctrl+K"],
    [{ platform: "Linux x86_64" }, false, "Ctrl+K"],
    [{}, false, "Ctrl+K"],
  ])("%j", (nav, mac, rotulo) => {
    expect(ehMac(nav)).toBe(mac);
    expect(rotuloDoAtalho(nav)).toBe(rotulo);
  });
});

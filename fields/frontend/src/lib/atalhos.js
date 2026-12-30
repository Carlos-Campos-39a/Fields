// Os atalhos de teclado do Fields'. Puro (recebe o evento e o navigator), para o teste não precisar
// de DOM. Quem executa a ação é o App; quem mostra a lista é layout/Atalhos.jsx.
//
// ⌘K / Ctrl+K vale em qualquer lugar, inclusive escrevendo. Os de UMA tecla só valem fora de campo
// de texto (`emCampo`) e sem modificador: Ctrl+C continua copiando.

const DE_UMA_TECLA = Object.freeze({
  "/": "paleta",
  "?": "ajuda",
  c: "conversar",
  n: "nova",
  v: "voltar",
  j: "proxima",
  k: "anterior",
  1: "home",
  2: "notas",
  3: "projetos",
  4: "kanban",
  5: "agenda",
  6: "pat",
  7: "papa",
});

/**
 * O keydown → o nome da ação, ou null. Tecla segurada (repeat) não repete a ação, e a tecla de uma
 * composição de IME (japonês, acentos mortos) não é atalho.
 */
export function acaoDoTeclado(e, { emCampo = false } = {}) {
  if (!e || e.repeat || e.isComposing || e.altKey) return null;
  const tecla = String(e.key ?? "").toLowerCase();
  if (e.metaKey || e.ctrlKey) return tecla === "k" && !e.shiftKey ? "paleta" : null;
  if (emCampo) return null;
  // Shift só em "?" e "/" (há teclado em que a barra o exige): Shift+N é outra coisa.
  if (e.shiftKey && tecla !== "?" && tecla !== "/") return null;
  return Object.hasOwn(DE_UMA_TECLA, tecla) ? DE_UMA_TECLA[tecla] : null;
}

/** O alvo do evento é um campo onde a tecla escreve (ou escolhe, no select)? */
export function ehCampo(alvo) {
  return Boolean(alvo?.closest?.('input, textarea, select, [contenteditable="true"]'));
}

/** Mac (ou iPad/iPhone com teclado)? Pela plataforma que o navegador declara; sem ela, não. */
export function ehMac(nav = globalThis.navigator) {
  const plataforma = nav?.userAgentData?.platform || nav?.platform || "";
  return /mac|iphone|ipad/i.test(plataforma);
}

/** O nome do atalho da paleta como a tela mostra: "⌘K" ou "Ctrl+K". */
export function rotuloDoAtalho(nav = globalThis.navigator) {
  return ehMac(nav) ? "⌘K" : "Ctrl+K";
}

/** A lista que a ajuda ("?") mostra, por grupo. */
export function listaDeAtalhos(nav = globalThis.navigator) {
  return [
    {
      grupo: "Ir para",
      itens: [
        { teclas: ["1"], rotulo: "Home" },
        { teclas: ["2"], rotulo: "Notas" },
        { teclas: ["3"], rotulo: "Projetos" },
        { teclas: ["4"], rotulo: "Kanban" },
        { teclas: ["5"], rotulo: "Agenda" },
        { teclas: ["6"], rotulo: "Pat" },
        { teclas: ["7"], rotulo: "Papa-léguas" },
        { teclas: ["V"], rotulo: "Voltar" },
      ],
    },
    {
      grupo: "Fazer",
      itens: [
        { teclas: [rotuloDoAtalho(nav), "/"], rotulo: "Buscar" },
        { teclas: ["C"], rotulo: "Conversar" },
        { teclas: ["N"], rotulo: "Nova nota" },
        { teclas: ["J"], rotulo: "Próxima nota" },
        { teclas: ["K"], rotulo: "Nota anterior" },
        { teclas: ["?"], rotulo: "Ver atalhos" },
      ],
    },
  ];
}

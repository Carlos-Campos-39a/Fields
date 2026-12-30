// A busca da paleta (layout/Paleta.jsx): só a conta, sem DOM.

/** Sem acento e em minúsculas: "agenda" acha "Agenda", e "proxima", "Próxima". */
export function normalizar(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

/**
 * Os comandos ({rotulo, termos?}) em que TODA palavra da busca começa uma palavra do rótulo ou dos
 * termos. Busca vazia devolve todos, na ordem.
 */
export function filtrarComandos(comandos, busca) {
  const palavras = normalizar(busca).split(/\s+/).filter(Boolean);
  if (palavras.length === 0) return comandos;
  return comandos.filter((c) => {
    const alvo = normalizar(`${c.rotulo} ${c.termos ?? ""}`).split(/\s+/);
    return palavras.every((p) => alvo.some((a) => a.startsWith(p)));
  });
}

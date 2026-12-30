// Busca de texto sem caixa e sem acento — "reuniao" acha "Reunião", "cafe" acha "Café".
//
// Duas metades que precisam concordar: normalizarBusca() no JS (o termo, e a memória, que filtra em
// memória) e sqlSemAcento() no Postgres (as colunas). O Postgres do Railway não tem a extensão
// unaccent, e criá-la exigiria superusuário; o translate() cobre o alfabeto do português e do
// francês, que é o que o Fields guarda.

// Só letras que o NFD decompõe (letra + diacrítico): é o que a metade do JS faz. Ligaduras como œ e
// æ ficam de fora de propósito — o JS não as decompõe, e mapeá-las só aqui faria "cœur" deixar de
// achar "cœur".
const COM_ACENTO = "áàâãäåéèêëíìîïóòôõöúùûüçñýÿ";
const SEM_ACENTO = "aaaaaaeeeeiiiiooooouuuucnyy";

/** Minúsculo e sem diacrítico. null/undefined → "". */
export function normalizarBusca(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * Expressão SQL da coluna normalizada. `expr` é SEMPRE um nome de coluna escrito no código, nunca
 * entrada de fora — entra no SQL por interpolação.
 */
export function sqlSemAcento(expr) {
  return `translate(lower(${expr}), '${COM_ACENTO}', '${SEM_ACENTO}')`;
}

/** Padrão LIKE de "contém", com o termo normalizado e os curingas do usuário escapados. */
export function padraoContem(texto) {
  return `%${normalizarBusca(texto).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

// ── Busca por PALAVRAS ────────────────────────────────────────────────────────
// "senha wifi" tem de achar "a senha do wi-fi do escritório". O "contém" da frase inteira não acha:
// exige as palavras coladas e na mesma ordem. Aqui o texto vira termos soltos, sem as palavras de
// ligação, e cada termo leva as grafias que valem por ele.

// Já normalizadas (sem acento). Só palavra que não identifica nada: na dúvida, fica de fora da lista.
const PALAVRAS_VAZIAS = new Set((
  "a o as os e ou um uma uns umas de do da dos das em no na nos nas ao aos por pelo pela pelos pelas " +
  "para pra pro com sem que qual quais quando onde quem como meu minha meus minhas me mim eu se foi era " +
  "eh sao sobre isso isto aquilo esse essa este esta"
).split(" "));

/** Teto de termos: um parágrafo colado na busca não vira uma consulta com cem condições. */
export const TERMOS_MAX = 12;

// "reunião"/"reuniões" e "senha"/"senhas". O singular em -s já sai por ser trecho do plural; só o
// inverso (buscar no plural o que foi escrito no singular) precisa de uma grafia a mais.
function grafias(termo) {
  if (/.{3}oes$/.test(termo)) return [termo, `${termo.slice(0, -3)}ao`];
  if (/.{3}ao$/.test(termo)) return [termo, `${termo.slice(0, -2)}oes`];
  if (/.{3}s$/.test(termo)) return [termo, termo.slice(0, -1)];
  return [termo];
}

/**
 * O texto de uma busca como lista de termos, cada um com as suas grafias: [["senha"], ["wifi"]].
 * Só com palavras de ligação ("quem é"), elas mesmas valem; sem letra nem número, lista vazia.
 */
export function termosDaBusca(texto) {
  // NFC de volta: o NFD separa também o sinal sonoro do japonês (が), que a coluna guarda junto.
  const palavras = [...new Set(normalizarBusca(texto).normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? [])];
  const uteis = palavras.filter((p) => !PALAVRAS_VAZIAS.has(p));
  return (uteis.length ? uteis : palavras).slice(0, TERMOS_MAX).map(grafias);
}

/** O texto SQL em que os termos são procurados: normalizado, e de novo sem hífen ("wi-fi" → "wifi"). */
export function sqlPalheiro(expr) {
  const n = sqlSemAcento(`coalesce(${expr}, '')`);
  return `(${n} || ' ' || replace(${n}, '-', ''))`;
}

/** Os padrões LIKE de um termo (as grafias), para `LIKE ANY(...)`. */
export const padroesDoTermo = (termo) => termo.map(padraoContem);

/**
 * Condição SQL "todas as palavras aparecem em algum destes campos", ou null sem termo nenhum.
 * `p` registra o parâmetro e devolve o $n; `exprs` são colunas escritas no código.
 */
export function sqlTodasAsPalavras(texto, exprs, p) {
  const termos = termosDaBusca(texto);
  if (termos.length === 0) return null;
  const palheiro = sqlPalheiro(`concat_ws(' ', ${exprs.join(", ")})`);
  return `(${termos.map((t) => `${palheiro} LIKE ANY(${p(padroesDoTermo(t))}::text[])`).join(" AND ")})`;
}

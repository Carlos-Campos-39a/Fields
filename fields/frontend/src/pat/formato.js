// Como a Pat escreve preço, distância, data e o que aconteceu. Puro; testado em formato.test.js.

const FUSO = "America/Sao_Paulo";
export const TIPO = Object.freeze({
  RESTAURANTE: { rotulo: "Restaurante", icone: "utensils" },
  BAR: { rotulo: "Bar", icone: "glass" },
  FESTA: { rotulo: "Festa", icone: "music" },
});
export const RESTRICOES = Object.freeze({
  vegetariano: "Vegetariano", vegano: "Vegano", "sem gluten": "Sem glúten", "sem lactose": "Sem lactose",
  "sem frutos do mar": "Sem frutos do mar", halal: "Halal", kosher: "Kosher", acessivel: "Acessível", "pet friendly": "Pet friendly",
});

export const cifroes = (faixa) => (faixa ? "$".repeat(faixa) : "");
export const reais = (v) => (v === null || v === undefined ? "" : `R$ ${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}`);
export const nota = (v) => (v === null || v === undefined ? "" : v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

/** "2026-12-31" → "31 de dez." — data de calendário, sem fuso. */
export function dataCurta(iso) {
  if (!iso) return "";
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "numeric", month: "short", timeZone: "UTC" });
}

export const horaDe = (ts) => new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: FUSO });
export const diaDe = (ts) => new Date(ts).toLocaleDateString("pt-BR", { day: "numeric", month: "short", timeZone: FUSO });

/** "agora", "há 12 min", "há 3 h", e depois a data. */
export function quando(ts, agora = Date.now()) {
  const min = Math.floor((agora - new Date(ts).getTime()) / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  if (min < 24 * 60) return `há ${Math.floor(min / 60)} h`;
  return diaDe(ts);
}

/** "5511999998888" → "+55 11 99999-8888"; o que não é brasileiro sai como "+dígitos". */
export function telefone(waId) {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(waId ?? "");
  return m ? `+55 ${m[1]} ${m[2]}-${m[3]}` : `+${waId ?? ""}`;
}

function textoDaBusca(d) {
  const partes = [
    d.cozinha || (d.tipo ? TIPO[d.tipo]?.rotulo.toLowerCase() : "lugares"),
    d.bairro && `em ${d.bairro}`,
    d.orcamento_por_pessoa && `até ${reais(d.orcamento_por_pessoa)}`,
    ...(d.restricoes ?? []).map((r) => RESTRICOES[r]?.toLowerCase() ?? r),
    ...(d.preferencias ?? []),
    d.data && `para ${dataCurta(d.data)}`,
  ].filter(Boolean);
  return partes.join(", ").replace(", em ", " em ");
}

/** Uma interação → {icone, texto}. O verbo sozinho serve às duas telas: a do operador e a do cliente. */
export function descrever({ tipo, dados = {}, local_nome: local, cupom }) {
  switch (tipo) {
    case "BUSCA": return { icone: "search", texto: `Buscou ${textoDaBusca(dados)}${dados.total === 0 ? " (sem resultado)" : ""}` };
    case "INDICACAO": return { icone: "map-pin", texto: `Recebeu a indicação de ${local}` };
    case "CUPOM": return { icone: "ticket", texto: `Pegou o cupom ${cupom?.codigo ? `${cupom.codigo} ` : ""}de ${local}` };
    case "FAVORITO": return { icone: "heart", texto: `Favoritou ${local}` };
    case "AVALIACAO": return { icone: "star", texto: `Deu nota ${dados.nota} para ${local}` };
    default: return { icone: "message", texto: tipo };
  }
}

// O domínio da Pat (o bot que acha restaurantes e festas): enums, limites e a validação do que entra
// pela API. Separado do domínio do Fields de propósito: a Pat não lê nem escreve nada dele.

import { z } from "zod";

export const TIPOS_LOCAL = Object.freeze(["RESTAURANTE", "BAR", "FESTA"]);
export const TIPOS_CUPOM = Object.freeze(["PERCENTUAL", "VALOR", "BRINDE"]);
export const ORIGENS_COMENTARIO = Object.freeze(["OPERADOR", "CLIENTE"]);
export const PAPEIS = Object.freeze(["USUARIO", "PAT"]);
export const TIPOS_INTERACAO = Object.freeze(["BUSCA", "INDICACAO", "CUPOM", "FAVORITO", "AVALIACAO"]);

/**
 * Vocabulário FECHADO de restrições. Restrição é filtro duro no ranking: um termo solto que não
 * casasse com etiqueta nenhuma esvaziaria a busca sem explicar por quê.
 */
export const RESTRICOES = Object.freeze([
  "vegetariano", "vegano", "sem gluten", "sem lactose", "sem frutos do mar", "halal", "kosher", "acessivel", "pet friendly",
]);

export const DATA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

const vazioParaNulo = (v) => (typeof v === "string" && v.trim() === "" ? null : v);
const textoAte = (max) => z.preprocess(vazioParaNulo, z.string().trim().max(max).nullable());
const obrigatorio = (max) => z.string().trim().min(1).max(max);
const numero = (esquema) => z.preprocess(vazioParaNulo, esquema.nullable());
const dataReal = z.string().regex(DATA).refine((v) => {
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
});
// Só https: a URL vira src/href na tela (javascript: e data: não passam).
const urlHttps = z.preprocess(vazioParaNulo, z.string().trim().max(2000).regex(/^https:\/\/[^\s]+$/i).nullable());
const etiquetas = z.array(z.string().trim().min(1).max(40)).max(20);

const CAMPOS_LOCAL = {
  tipo: z.enum(TIPOS_LOCAL),
  nome: obrigatorio(120),
  descricao: textoAte(1000),
  endereco: textoAte(300),
  bairro: textoAte(80),
  cidade: textoAte(80),
  lat: numero(z.number().min(-90).max(90)),
  lng: numero(z.number().min(-180).max(180)),
  maps_url: urlHttps,
  faixa_preco: numero(z.number().int().min(1).max(4)),
  preco_medio: numero(z.number().int().min(0).max(100000)),
  cozinha: textoAte(80),
  tags: etiquetas,
  restricoes: z.array(z.enum(RESTRICOES)).max(RESTRICOES.length),
  horario: textoAte(300),
  telefone: textoAte(40),
  instagram: textoAte(80),
  foto_url: urlHttps,
  data_evento: z.preprocess(vazioParaNulo, dataReal.nullable()),
  hora_evento: z.preprocess(vazioParaNulo, z.string().regex(HORA).nullable()),
  ativo: z.boolean(),
};
const CAMPOS_CUPOM = {
  local_id: obrigatorio(64),
  codigo: obrigatorio(40),
  descricao: textoAte(300),
  tipo: z.enum(TIPOS_CUPOM),
  valor: numero(z.number().positive().max(100000)),
  validade: z.preprocess(vazioParaNulo, dataReal.nullable()),
  limite_usos: numero(z.number().int().positive().max(1000000)),
  ativo: z.boolean(),
};
const CAMPOS_DICA = {
  titulo: obrigatorio(120),
  texto: obrigatorio(1000),
  bairro: textoAte(80),
  tags: etiquetas,
  local_id: z.preprocess(vazioParaNulo, z.string().max(64).nullable()),
  ativa: z.boolean(),
};

// Sem .default(): quem dá o padrão é o banco. Num PATCH, um default reescreveria campo não enviado.
const criar = (campos, obrigatorios) => z.strictObject(Object.fromEntries(
  Object.entries(campos).map(([k, s]) => [k, obrigatorios.includes(k) ? s : s.optional()])
));
export const LOCAL_NOVO = criar(CAMPOS_LOCAL, ["tipo", "nome"]);
export const LOCAL_EDICAO = criar(CAMPOS_LOCAL, []);
export const CUPOM_NOVO = criar(CAMPOS_CUPOM, ["local_id", "codigo", "tipo"]);
export const CUPOM_EDICAO = criar(CAMPOS_CUPOM, []);
export const DICA_NOVA = criar(CAMPOS_DICA, ["titulo", "texto"]);
export const DICA_EDICAO = criar(CAMPOS_DICA, []);
export const COMENTARIO_NOVO = z.strictObject({
  autor: textoAte(80).optional(),
  nota: numero(z.number().int().min(1).max(5)).optional(),
  texto: obrigatorio(1000),
});
export const COLUNAS_JSON = Object.freeze(["tags", "restricoes"]);

/** O cupom em palavras: "15% de desconto", "R$ 20 de desconto", ou a descrição do brinde. */
export function beneficioDoCupom({ tipo, valor, descricao }) {
  const n = valor === null || valor === undefined ? null : Number(valor);
  const formatado = n === null ? null : n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  if (tipo === "PERCENTUAL" && formatado) return `${formatado}% de desconto`;
  if (tipo === "VALOR" && formatado) return `R$ ${formatado} de desconto`;
  return descricao || "Brinde";
}

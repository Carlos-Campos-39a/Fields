// O catálogo da Pat: locais, comentários, cupons e dicas. Todo SQL dessas quatro tabelas mora aqui.
// Assinatura (db, ...args); recusa com motivo e, em DADOS_INVALIDOS, os campos que falharam.

import { v4 as uuidv4 } from "uuid";
import { tx } from "../../db/pool.js";
import { recusa, sucesso } from "../../lib/erros.js";
import { hojeISO } from "../../lib/datas.js";
import { sqlTodasAsPalavras } from "../../lib/texto.js";
import {
  COLUNAS_JSON, COMENTARIO_NOVO, CUPOM_EDICAO, CUPOM_NOVO, DICA_EDICAO, DICA_NOVA, LOCAL_EDICAO, LOCAL_NOVO, beneficioDoCupom,
} from "../../pat/dominio.js";
import { resolverLinkDoMaps } from "../../pat/localizacao.js";

const invalido = (erro) => ({
  ...recusa("DADOS_INVALIDOS"),
  campos: [...new Set(erro.issues.flatMap((i) => (i.path.length ? [String(i.path[0])] : i.keys ?? ["corpo"])))],
});

function validar(esquema, corpo) {
  const r = esquema.safeParse(corpo ?? {});
  return r.success ? sucesso(r.data) : invalido(r.error);
}

// Os nomes de coluna saem das chaves de um z.strictObject: nunca do corpo do request.
const paraBanco = (k, v) => (COLUNAS_JSON.includes(k) ? JSON.stringify(v ?? []) : v);
const enviados = (dados) => Object.entries(dados).filter(([, v]) => v !== undefined);

async function inserir(db, tabela, dados) {
  const id = uuidv4();
  const pares = [["id", id], ...enviados(dados)];
  await db.query(
    `INSERT INTO ${tabela} (${pares.map(([k]) => k).join(",")}) VALUES (${pares.map((_, i) => `$${i + 1}`).join(",")})`,
    pares.map(([k, v]) => paraBanco(k, v))
  );
  return id;
}

async function editar(db, tabela, id, dados, extra = "") {
  const pares = enviados(dados);
  if (pares.length === 0) return recusa("NADA_A_ATUALIZAR");
  const { rowCount } = await db.query(
    `UPDATE ${tabela} SET ${pares.map(([k], i) => `${k} = $${i + 2}`).join(", ")}${extra} WHERE id = $1 AND deleted_at IS NULL`,
    [id, ...pares.map(([k, v]) => paraBanco(k, v))]
  );
  return rowCount ? sucesso(id) : recusa("NAO_ENCONTRADO");
}

async function carimbar(db, tabela, id, excluir) {
  const { rowCount } = await db.query(
    `UPDATE ${tabela} SET deleted_at = ${excluir ? "NOW()" : "NULL"} WHERE id = $1 AND deleted_at IS ${excluir ? "NULL" : "NOT NULL"}`, [id]
  );
  return rowCount ? sucesso({ id }) : recusa("NAO_ENCONTRADO");
}

const excluir = (tabela) => (db, id) => carimbar(db, tabela, id, true);
const restaurar = (tabela) => (db, id) => carimbar(db, tabela, id, false);

// ── Locais ────────────────────────────────────────────────────────────────────

const USOS = "(SELECT COUNT(*)::int FROM pat_interacoes i WHERE i.cupom_id = k.id AND i.tipo = 'CUPOM')";
/** O cupom que pode ser entregue hoje ($1): ativo, no prazo e com uso sobrando. */
const CUPOM_VALIDO = `k.deleted_at IS NULL AND k.ativo AND (k.validade IS NULL OR k.validade >= $1)
  AND (k.limite_usos IS NULL OR ${USOS} < k.limite_usos)`;

const SELECT_LOCAIS = `
  SELECT l.*, n.nota, n.avaliacoes, n.comentarios,
    EXISTS (SELECT 1 FROM pat_cupons k WHERE k.local_id = l.id AND ${CUPOM_VALIDO}) AS tem_cupom
  FROM pat_locais l
  LEFT JOIN LATERAL (
    SELECT AVG(c.nota)::float8 AS nota, COUNT(c.nota)::int AS avaliacoes, COUNT(*)::int AS comentarios
    FROM pat_comentarios c WHERE c.local_id = l.id AND c.deleted_at IS NULL
  ) n ON true
  WHERE l.deleted_at IS NULL`;

export async function listarLocais(db, { tipo, busca, soAtivos = false } = {}) {
  const params = [hojeISO()];
  const p = (v) => `$${params.push(v)}`;
  let sql = SELECT_LOCAIS;
  if (soAtivos) sql += " AND l.ativo";
  if (tipo) sql += ` AND l.tipo = ${p(String(tipo))}`;
  const palavras = busca ? sqlTodasAsPalavras(String(busca), ["l.nome", "l.cozinha", "l.bairro", "l.cidade", "l.tags::text"], p) : null;
  if (palavras) sql += ` AND ${palavras}`;
  const { rows } = await db.query(`${sql} ORDER BY l.nome, l.id`, params);
  return rows;
}

export async function obterLocal(db, id, { soAtivos = false } = {}) {
  const { rows: [local] } = await db.query(`${SELECT_LOCAIS} AND l.id = $2${soAtivos ? " AND l.ativo" : ""}`, [hojeISO(), String(id)]);
  if (!local) return recusa("NAO_ENCONTRADO");
  const { rows: comentarios } = await db.query(
    `SELECT id, autor, nota, texto, origem, criado_em FROM pat_comentarios
     WHERE local_id = $1 AND deleted_at IS NULL ORDER BY criado_em DESC, id LIMIT 100`, [local.id]
  );
  return sucesso({ ...local, lista_comentarios: comentarios, cupons: await listarCupons(db, { localId: local.id }) });
}

/** As coordenadas digitadas mandam; sem elas, saem do link do Maps. */
async function comCoordenadas(dados, resolver) {
  if (!dados.maps_url || (Number.isFinite(dados.lat) && Number.isFinite(dados.lng))) return dados;
  const achado = await resolver(dados.maps_url);
  return achado ? { ...dados, lat: achado.lat, lng: achado.lng } : dados;
}
/** Meia coordenada não é posição: entram as duas ou nenhuma. */
const coordenadasTortas = (d) => Number.isFinite(d.lat) !== Number.isFinite(d.lng);

export async function criarLocal(db, corpo, { resolver = resolverLinkDoMaps } = {}) {
  const v = validar(LOCAL_NOVO, corpo);
  if (!v.ok) return v;
  if (coordenadasTortas(v.valor)) return { ...recusa("DADOS_INVALIDOS"), campos: ["lat", "lng"] };
  const id = await inserir(db, "pat_locais", await comCoordenadas(v.valor, resolver));
  return obterLocal(db, id);
}

export async function editarLocal(db, id, corpo, { resolver = resolverLinkDoMaps } = {}) {
  const v = validar(LOCAL_EDICAO, corpo);
  if (!v.ok) return v;
  if (coordenadasTortas(v.valor)) return { ...recusa("DADOS_INVALIDOS"), campos: ["lat", "lng"] };
  const r = await editar(db, "pat_locais", id, await comCoordenadas(v.valor, resolver), ", atualizado_em = NOW()");
  return r.ok ? obterLocal(db, id) : r;
}

export const excluirLocal = excluir("pat_locais");
export const restaurarLocal = restaurar("pat_locais");

// ── Comentários ───────────────────────────────────────────────────────────────

export async function comentarComoOperador(db, localId, corpo) {
  const v = validar(COMENTARIO_NOVO, corpo);
  if (!v.ok) return v;
  const { rowCount } = await db.query("SELECT 1 FROM pat_locais WHERE id = $1 AND deleted_at IS NULL", [localId]);
  if (!rowCount) return recusa("NAO_ENCONTRADO");
  await inserir(db, "pat_comentarios", { ...v.valor, local_id: localId, origem: "OPERADOR" });
  return obterLocal(db, localId);
}
export const excluirComentario = excluir("pat_comentarios");

// ── Cupons ────────────────────────────────────────────────────────────────────

const cupomDaLinha = (k) => ({ ...k, beneficio: beneficioDoCupom(k) });

export async function listarCupons(db, { localId = null, soValidos = false } = {}) {
  const { rows } = await db.query(
    `SELECT k.*, l.nome AS local_nome, ${USOS} AS usos, (${CUPOM_VALIDO}) AS valido
     FROM pat_cupons k JOIN pat_locais l ON l.id = k.local_id AND l.deleted_at IS NULL
     WHERE k.deleted_at IS NULL AND ($2::text IS NULL OR k.local_id = $2)
     ORDER BY valido DESC, k.criado_em DESC, k.id`, [hojeISO(), localId]
  );
  return rows.filter((k) => !soValidos || k.valido).map(cupomDaLinha);
}

const obterCupom = async (db, id) => {
  const achado = (await listarCupons(db)).find((k) => k.id === id);
  return achado ? sucesso(achado) : recusa("NAO_ENCONTRADO");
};
const localExiste = async (db, id) =>
  (await db.query("SELECT 1 FROM pat_locais WHERE id = $1 AND deleted_at IS NULL", [id])).rowCount > 0;

/** Desconto sem número, ou acima de 100%, viraria promessa errada na conversa. */
const valorTorto = ({ tipo, valor }) =>
  tipo !== "BRINDE" && (!(valor > 0) || (tipo === "PERCENTUAL" && valor > 100));

export async function criarCupom(db, corpo) {
  const v = validar(CUPOM_NOVO, corpo);
  if (!v.ok) return v;
  if (valorTorto(v.valor)) return { ...recusa("DADOS_INVALIDOS"), campos: ["valor"] };
  if (!(await localExiste(db, v.valor.local_id))) return { ...recusa("DADOS_INVALIDOS"), campos: ["local_id"] };
  return obterCupom(db, await inserir(db, "pat_cupons", v.valor));
}

export async function editarCupom(db, id, corpo) {
  const v = validar(CUPOM_EDICAO, corpo);
  if (!v.ok) return v;
  const { rows: [atual] } = await db.query("SELECT * FROM pat_cupons WHERE id = $1 AND deleted_at IS NULL", [id]);
  if (!atual) return recusa("NAO_ENCONTRADO");
  const final = { ...atual, ...Object.fromEntries(enviados(v.valor)) };
  if (valorTorto(final)) return { ...recusa("DADOS_INVALIDOS"), campos: ["valor"] };
  if (!(await localExiste(db, final.local_id))) return { ...recusa("DADOS_INVALIDOS"), campos: ["local_id"] };
  const r = await editar(db, "pat_cupons", id, v.valor);
  return r.ok ? obterCupom(db, id) : r;
}
export const excluirCupom = excluir("pat_cupons");

/**
 * Entrega um cupom válido do local ao contato. Pedir de novo devolve o MESMO cupom, sem gastar outro
 * uso. O FOR UPDATE na linha do cupom é o que segura o limite: duas pessoas pedindo o último ao mesmo
 * tempo, só uma leva.
 */
export async function entregarCupom(db, contatoId, localId) {
  return tx(db, async (c) => {
    const hoje = hojeISO();
    const { rows: [ja] } = await c.query(
      `SELECT k.* FROM pat_interacoes i JOIN pat_cupons k ON k.id = i.cupom_id
       WHERE i.contato_id = $1 AND k.local_id = $2 AND i.tipo = 'CUPOM' AND k.deleted_at IS NULL AND k.ativo
         AND (k.validade IS NULL OR k.validade >= $3)
       ORDER BY i.id DESC LIMIT 1`, [contatoId, localId, hoje]
    );
    if (ja) return sucesso({ ...cupomDaLinha(ja), repetido: true });
    const { rows: candidatos } = await c.query(
      `SELECT k.* FROM pat_cupons k JOIN pat_locais l ON l.id = k.local_id AND l.deleted_at IS NULL AND l.ativo
       WHERE k.local_id = $1 AND k.deleted_at IS NULL AND k.ativo AND (k.validade IS NULL OR k.validade >= $2)
       ORDER BY k.criado_em DESC, k.id FOR UPDATE OF k`, [localId, hoje]
    );
    for (const k of candidatos) {
      const { rowCount } = await c.query(
        `INSERT INTO pat_interacoes (contato_id, tipo, local_id, cupom_id)
         SELECT $1::text, 'CUPOM', $2::text, $3::text
         WHERE $4::int IS NULL OR (SELECT COUNT(*) FROM pat_interacoes WHERE cupom_id = $3::text AND tipo = 'CUPOM') < $4
         ON CONFLICT DO NOTHING`, [contatoId, localId, k.id, k.limite_usos]
      );
      if (rowCount) return sucesso({ ...cupomDaLinha(k), repetido: false });
    }
    return recusa("SEM_CUPOM");
  });
}

// ── Dicas ─────────────────────────────────────────────────────────────────────

export async function listarDicas(db, { busca, bairro, soAtivas = false, limite = 200 } = {}) {
  const params = [];
  const p = (v) => `$${params.push(v)}`;
  let sql = `SELECT d.*, l.nome AS local_nome FROM pat_dicas d
    LEFT JOIN pat_locais l ON l.id = d.local_id AND l.deleted_at IS NULL WHERE d.deleted_at IS NULL`;
  if (soAtivas) sql += " AND d.ativa";
  const palavras = busca ? sqlTodasAsPalavras(String(busca), ["d.titulo", "d.texto", "d.bairro", "d.tags::text"], p) : null;
  if (palavras) sql += ` AND ${palavras}`;
  // As do bairro da pessoa primeiro; as outras continuam valendo.
  sql += ` ORDER BY (lower(coalesce(d.bairro, '')) = lower(${p(bairro ?? "-")})) DESC, d.criado_em DESC, d.id LIMIT ${p(limite)}`;
  return (await db.query(sql, params)).rows;
}

async function gravarDica(db, esquema, corpo, gravar) {
  const v = validar(esquema, corpo);
  if (!v.ok) return v;
  if (v.valor.local_id && !(await localExiste(db, v.valor.local_id))) return { ...recusa("DADOS_INVALIDOS"), campos: ["local_id"] };
  const r = await gravar(v.valor);
  if (!r.ok) return r;
  return sucesso((await listarDicas(db)).find((d) => d.id === r.valor));
}
export const criarDica = (db, corpo) =>
  gravarDica(db, DICA_NOVA, corpo, async (d) => sucesso(await inserir(db, "pat_dicas", d)));
export const editarDica = (db, id, corpo) => gravarDica(db, DICA_EDICAO, corpo, (d) => editar(db, "pat_dicas", id, d));
export const excluirDica = excluir("pat_dicas");

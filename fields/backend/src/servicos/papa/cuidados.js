// O que cerca o treino: os tênis (e quanto já rodaram) e as dores.

import { v4 as uuidv4 } from "uuid";
import { recusa, sucesso } from "../../lib/erros.js";
import { DOR_EDICAO, DOR_NOVA, LIMITE_KM_PADRAO, TENIS_EDICAO, TENIS_NOVO, invalido, validar } from "../../papa/dominio.js";
import { comCorredor } from "./corredores.js";
import { reconciliar } from "./panorama.js";

const atualizar = (cx, tabela, id, corredorId, campos) => cx.query(
  `UPDATE ${tabela} SET ${campos.map(([k], i) => `${k} = $${i + 3}`).join(", ")} WHERE id = $1 AND corredor_id = $2`,
  [id, corredorId, ...campos.map(([, x]) => x)]
);
const soUmPrincipal = (cx, corredorId, id) =>
  cx.query("UPDATE papa_tenis SET principal = (id = $2) WHERE corredor_id = $1", [corredorId, id]);

async function tenisDepois(cx, corredor, hoje, id) {
  return sucesso((await reconciliar(cx, corredor, hoje)).tenis.find((t) => t.id === id));
}

export async function criarTenis(db, corredorId, dados, { hoje }) {
  const v = validar(TENIS_NOVO, dados);
  if (!v.ok) return v;
  const { nome, km_inicial, limite_km, principal } = v.valor;
  return comCorredor(db, corredorId, async (cx, corredor) => {
    const id = uuidv4();
    await cx.query("INSERT INTO papa_tenis (id, corredor_id, nome, km_inicial, limite_km) VALUES ($1,$2,$3,$4,$5)",
      [id, corredorId, nome, km_inicial ?? 0, limite_km ?? LIMITE_KM_PADRAO]);
    if (principal) await soUmPrincipal(cx, corredorId, id);
    return tenisDepois(cx, corredor, hoje, id);
  });
}

export async function editarTenis(db, corredorId, id, dados, { hoje }) {
  const v = validar(TENIS_EDICAO, dados);
  if (!v.ok) return v;
  const { principal, ...resto } = v.valor;
  if (resto.km_inicial === null) resto.km_inicial = 0;
  if (resto.limite_km === null) resto.limite_km = LIMITE_KM_PADRAO;
  // Aposentado não pode continuar sendo o que os treinos novos gastam.
  const fixo = resto.aposentado ? false : principal;
  const campos = Object.entries({ ...resto, ...(fixo === false ? { principal: false } : {}) });
  if (!campos.length && !fixo) return recusa("NADA_A_ATUALIZAR");
  return comCorredor(db, corredorId, async (cx, corredor) => {
    const { rowCount } = campos.length ? await atualizar(cx, "papa_tenis", id, corredorId, campos)
      : await cx.query("SELECT 1 FROM papa_tenis WHERE id = $1 AND corredor_id = $2", [id, corredorId]);
    if (!rowCount) return recusa("NAO_ENCONTRADO");
    if (fixo) await soUmPrincipal(cx, corredorId, id);
    return tenisDepois(cx, corredor, hoje, id);
  });
}

/** Só some o tênis cadastrado por engano. O que já rodou se aposenta, para não apagar a história. */
export async function apagarTenis(db, corredorId, id) {
  return comCorredor(db, corredorId, async (cx) => {
    const { rowCount: usado } = await cx.query("SELECT 1 FROM papa_treinos WHERE tenis_id = $1 AND deleted_at IS NULL LIMIT 1", [id]);
    if (usado) return recusa("TENIS_EM_USO");
    const { rowCount } = await cx.query("DELETE FROM papa_tenis WHERE id = $1 AND corredor_id = $2", [id, corredorId]);
    return rowCount ? sucesso({ id }) : recusa("NAO_ENCONTRADO");
  });
}

const dorDe = async (cx, corredorId, id) => (await cx.query(
  "SELECT id, parte, intensidade, nota, desde, resolvida_em FROM papa_dores WHERE id = $1 AND corredor_id = $2", [id, corredorId]
)).rows[0];

export async function registrarDor(db, corredorId, dados, { hoje }) {
  const v = validar(DOR_NOVA, dados);
  if (!v.ok) return v;
  const { parte, intensidade, nota, desde } = v.valor;
  if (desde && desde > hoje) return invalido("desde");
  return comCorredor(db, corredorId, async (cx) => {
    const id = uuidv4();
    await cx.query("INSERT INTO papa_dores (id, corredor_id, parte, intensidade, nota, desde) VALUES ($1,$2,$3,$4,$5,$6)",
      [id, corredorId, parte, intensidade ?? null, nota ?? null, desde ?? hoje]);
    return sucesso(await dorDe(cx, corredorId, id));
  });
}

export async function editarDor(db, corredorId, id, dados, { hoje }) {
  const v = validar(DOR_EDICAO, dados);
  if (!v.ok) return v;
  const { resolvida, ...resto } = v.valor;
  if (resto.desde && resto.desde > hoje) return invalido("desde");
  if (resto.desde === null) delete resto.desde;
  const campos = Object.entries({ ...resto, ...(resolvida === undefined ? {} : { resolvida_em: resolvida ? hoje : null }) });
  if (!campos.length) return recusa("NADA_A_ATUALIZAR");
  return comCorredor(db, corredorId, async (cx, corredor) => {
    const { rowCount } = await atualizar(cx, "papa_dores", id, corredorId, campos);
    if (!rowCount) return recusa("NAO_ENCONTRADO");
    const { novas } = await reconciliar(cx, corredor, hoje);
    return sucesso({ ...await dorDe(cx, corredorId, id), novas });
  });
}

export async function apagarDor(db, corredorId, id, { hoje }) {
  return comCorredor(db, corredorId, async (cx, corredor) => {
    const { rowCount } = await cx.query("DELETE FROM papa_dores WHERE id = $1 AND corredor_id = $2", [id, corredorId]);
    if (!rowCount) return recusa("NAO_ENCONTRADO");
    await reconciliar(cx, corredor, hoje);
    return sucesso({ id });
  });
}

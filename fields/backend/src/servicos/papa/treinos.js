// Os treinos: registrar, corrigir, apagar. Registrar é onde tudo se encontra — a sessão do plano que
// ele cumpre, o tênis que gasta, o recorde e a medalha que traz — e devolve isso pronto.

import { v4 as uuidv4 } from "uuid";
import { recusa, sucesso } from "../../lib/erros.js";
import { TREINO_EDICAO, TREINO_NOVO, conferirTreino, ehCorrida, invalido, itensParaColuna, paraColunas, semSobras, validar } from "../../papa/dominio.js";
import { casarSessao, chaveDoExercicio, recordes, recordesBatidos } from "../../papa/metricas.js";
import { comCorredor } from "./corredores.js";
import { reconciliar } from "./panorama.js";

const COLUNAS = ["data", "hora", "tipo", "distancia_m", "duracao_s", "fc_media", "elevacao_m", "esforco", "sensacao", "observacao",
  "atividade", "exercicios", "estacoes", "tenis_id", "sessao_id", "fora_do_plano"];

const EM_JSON = new Set(["exercicios", "estacoes"]);
/** O pg faria de uma lista um array do Postgres; a coluna é jsonb. */
const valores = (t) => COLUNAS.map((k) => (EM_JSON.has(k) && t[k] ? JSON.stringify(t[k]) : t[k] ?? null));

/** O que faz de dois treinos o mesmo treino contado duas vezes. */
const assinatura = (t) => JSON.stringify([t.data, t.tipo, t.distancia_m ?? null, t.duracao_s ?? null, chaveDoExercicio(t.atividade),
  (t.exercicios ?? []).map((e) => [chaveDoExercicio(e.nome), e.series, e.repeticoes ?? 0, e.carga_kg ?? 0, e.duracao_s ?? 0]),
  (t.estacoes ?? []).map((e) => [e.estacao, e.duracao_s ?? 0, e.distancia_m ?? 0, e.repeticoes ?? 0])]);

const sessoesLivres = async (db, corredorId, exceto = null) => (await db.query(
  `SELECT s.* FROM papa_sessoes s JOIN papa_planos p ON p.id = s.plano_id
   WHERE s.corredor_id = $1 AND (p.ativo OR s.data < p.arquivado_em)
     AND NOT EXISTS (SELECT 1 FROM papa_treinos t WHERE t.sessao_id = s.id AND t.deleted_at IS NULL AND t.id IS DISTINCT FROM $2)
   ORDER BY s.data, s.criado_em, s.id`, [corredorId, exceto]
)).rows;

/** O tênis é dele? E, sem escolha, o principal — ou o único em uso. */
async function resolverTenis(db, corredorId, treino, escolhido) {
  if (escolhido) {
    const { rowCount } = await db.query("SELECT 1 FROM papa_tenis WHERE id = $1 AND corredor_id = $2", [escolhido, corredorId]);
    return rowCount ? { ok: true, id: escolhido } : invalido("tenis_id");
  }
  if (escolhido === null || !ehCorrida(treino)) return { ok: true, id: null };
  const { rows } = await db.query("SELECT id, principal FROM papa_tenis WHERE corredor_id = $1 AND NOT aposentado", [corredorId]);
  return { ok: true, id: (rows.find((t) => t.principal) ?? (rows.length === 1 ? rows[0] : null))?.id ?? null };
}

/** A sessão pedida, a que casa sozinha, ou nenhuma. */
async function resolverSessao(db, corredorId, treino, pedida) {
  if (treino.fora_do_plano) return { ok: true, id: null };
  const livres = await sessoesLivres(db, corredorId, treino.id);
  if (pedida) return livres.some((s) => s.id === pedida) ? { ok: true, id: pedida } : invalido("sessao_id");
  return { ok: true, id: casarSessao(treino, livres)?.id ?? null };
}

/** O que mudou com a escrita, para o bot comentar e a tela comemorar. */
function desfecho(depois, id, recordesDeAntes) {
  const treino = depois.treinos.find((t) => t.id === id);
  return {
    treino,
    sessao: depois.sessoes.find((s) => s.id === treino.sessao_id) ?? null,
    tenis: depois.tenis.find((t) => t.id === treino.tenis_id) ?? null,
    recordes: recordesBatidos(recordesDeAntes, depois.recordes),
    conquistas: depois.novas,
    semana: depois.semana,
    sequencia: depois.sequencia,
  };
}

const vivos = async (db, corredorId) =>
  (await db.query("SELECT id, data, tipo, distancia_m, duracao_s, atividade, exercicios, estacoes FROM papa_treinos WHERE corredor_id = $1 AND deleted_at IS NULL", [corredorId])).rows;

/**
 * Registra. Um treino igual (dia, tipo, medidas e exercícios) já gravado vira a recusa POSSIVEL_DUPLICADO, a não
 * ser com `confirmar`: a pessoa conta o mesmo treino por áudio e depois por texto.
 */
export async function registrarTreino(db, corredorId, dados, { hoje, origem, confirmar = false }) {
  const v = validar(TREINO_NOVO, dados);
  if (!v.ok) return v;
  const { sessao_id: pedida, tenis_id: tenis, ...resto } = paraColunas(v.valor);
  const novo = { fora_do_plano: false, ...resto, id: uuidv4() };
  const c = conferirTreino(novo, hoje);
  if (!c.ok) return c;
  return comCorredor(db, corredorId, async (cx, corredor) => {
    const antes = await vivos(cx, corredorId);
    const igual = antes.find((t) => assinatura(t) === assinatura(novo));
    if (igual && !confirmar) return { ...recusa("POSSIVEL_DUPLICADO"), treino_id: igual.id };
    const rt = await resolverTenis(cx, corredorId, novo, tenis);
    if (!rt.ok) return rt;
    const rs = await resolverSessao(cx, corredorId, novo, pedida);
    if (!rs.ok) return rs;
    const linha = { ...novo, tenis_id: rt.id, sessao_id: rs.id };
    await cx.query(
      `INSERT INTO papa_treinos (id, corredor_id, origem, ${COLUNAS.join(", ")}) VALUES ($1,$2,$3,${COLUNAS.map((_, i) => `$${i + 4}`).join(",")})`,
      [linha.id, corredorId, origem, ...valores(linha)]
    );
    return sucesso(desfecho(await reconciliar(cx, corredor, hoje), linha.id, recordes(antes)));
  });
}

/**
 * Corrige; `mais` = {exercicios, estacoes} soma ao que já está, dentro da trava do corredor. Mudou o dia, o tipo ou a distância, o treino procura
 * de novo a sessão dele.
 */
export async function corrigirTreino(db, corredorId, treinoId, dados, { hoje, mais = {} }) {
  const v = validar(TREINO_EDICAO, dados);
  if (!v.ok) return v;
  const mudou = paraColunas(v.valor);
  const somar = Object.entries(mais).filter(([, itens]) => itens?.length);
  if (Object.keys(mudou).length + somar.length === 0) return recusa("NADA_A_ATUALIZAR");
  return comCorredor(db, corredorId, async (cx, corredor) => {
    const { rows: [atual] } = await cx.query("SELECT * FROM papa_treinos WHERE id = $1 AND corredor_id = $2 AND deleted_at IS NULL", [treinoId, corredorId]);
    if (!atual) return recusa("NAO_ENCONTRADO");
    // Só o que JÁ estava sobra calado na troca de tipo; o que veio agora e não cabe é recusado abaixo.
    const novo = { ...(mudou.tipo ? semSobras({ ...atual, tipo: mudou.tipo }) : atual), ...mudou };
    for (const [k, itens] of somar) novo[k] = [...(novo[k] ?? []), ...itensParaColuna(itens)];
    if (mudou.sessao_id) novo.fora_do_plano = false;
    else if (mudou.sessao_id === null && mudou.fora_do_plano === undefined) novo.fora_do_plano = true;
    const c = conferirTreino(novo, hoje);
    if (!c.ok) return c;
    if (mudou.tenis_id) {
      const rt = await resolverTenis(cx, corredorId, novo, mudou.tenis_id);
      if (!rt.ok) return rt;
    }
    const recasar = mudou.sessao_id || novo.fora_do_plano !== atual.fora_do_plano ||
      ["data", "tipo", "distancia_m"].some((k) => novo[k] !== atual[k]);
    if (recasar) {
      const rs = await resolverSessao(cx, corredorId, novo, mudou.sessao_id);
      if (!rs.ok) return rs;
      novo.sessao_id = rs.id;
    }
    const antes = await vivos(cx, corredorId);
    await cx.query(`UPDATE papa_treinos SET ${COLUNAS.map((k, i) => `${k} = $${i + 2}`).join(", ")} WHERE id = $1`,
      [treinoId, ...valores(novo)]);
    return sucesso(desfecho(await reconciliar(cx, corredor, hoje), treinoId, recordes(antes)));
  });
}

export async function apagarTreino(db, corredorId, treinoId, { hoje }) {
  return comCorredor(db, corredorId, async (cx, corredor) => {
    const { rows: [t] } = await cx.query(
      "UPDATE papa_treinos SET deleted_at = NOW(), sessao_id = NULL WHERE id = $1 AND corredor_id = $2 AND deleted_at IS NULL RETURNING id, data, tipo, distancia_m, duracao_s",
      [treinoId, corredorId]
    );
    if (!t) return recusa("NAO_ENCONTRADO");
    await reconciliar(cx, corredor, hoje);
    return sucesso(t);
  });
}

/**
 * O plano chegou depois do treino: casa os treinos soltos com as sessões do MESMO dia. Dentro da
 * transação de quem gravou o plano.
 */
export async function casarSoltos(cx, corredorId) {
  const { rows: soltos } = await cx.query(
    `SELECT * FROM papa_treinos WHERE corredor_id = $1 AND deleted_at IS NULL AND sessao_id IS NULL AND NOT fora_do_plano ORDER BY data, criado_em`, [corredorId]
  );
  if (!soltos.length) return;
  let livres = await sessoesLivres(cx, corredorId);
  for (const t of soltos) {
    const s = casarSessao(t, livres.filter((l) => l.data === t.data));
    if (!s) continue;
    await cx.query("UPDATE papa_treinos SET sessao_id = $2 WHERE id = $1", [t.id, s.id]);
    livres = livres.filter((l) => l !== s);
  }
}

// Quem corre: o corredor, o espelho da conversa e a trava em que toda escrita dele roda. Todo acesso é
// por corredor_id — fora a lista do operador, nada aqui junta dados de duas pessoas.

import { v4 as uuidv4 } from "uuid";
import { recusa, sucesso } from "../../lib/erros.js";
import { txOuRecusa } from "../../db/pool.js";
import { formaCanonicaWaId } from "../../integracoes/leschats.js";
import { PERFIL, validar } from "../../papa/dominio.js";
import { reconciliar } from "./panorama.js";

/** Acha ou cria. As duas grafias do celular brasileiro (com e sem o 9) são a mesma pessoa. */
export async function garantirCorredor(db, { waId, nome = null, conversationId = null }) {
  const canonico = formaCanonicaWaId(waId) ?? String(waId);
  const { rows: [c] } = await db.query(
    `INSERT INTO papa_corredores (id, wa_id, nome, conversation_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT (wa_id) DO UPDATE SET nome = COALESCE(EXCLUDED.nome, papa_corredores.nome),
       conversation_id = COALESCE(EXCLUDED.conversation_id, papa_corredores.conversation_id), ultima_em = NOW()
     RETURNING *`, [uuidv4(), canonico, nome ? String(nome).replace(/\s+/g, " ").trim().slice(0, 80) : null, conversationId]
  );
  return c;
}

/**
 * Toda escrita de um corredor passa por aqui: transação com a linha dele travada. O bot e a tela podem
 * escrever ao mesmo tempo, e casar um treino com uma sessão livre é ler e depois gravar. Uma recusa de
 * `fn` desfaz tudo.
 */
export function comCorredor(db, id, fn) {
  return txOuRecusa(db, async (c) => {
    const { rows: [corredor] } = await c.query("SELECT * FROM papa_corredores WHERE id = $1 FOR UPDATE", [id]);
    return corredor ? fn(c, corredor) : recusa("NAO_ENCONTRADO");
  });
}

/** Junta ao que já se sabe; null apaga o campo. */
export async function salvarPerfil(db, id, dados, { hoje }) {
  const v = validar(PERFIL, dados);
  if (!v.ok) return v;
  return comCorredor(db, id, async (cx) => {
    const { rows: [c] } = await cx.query(
      "UPDATE papa_corredores SET perfil = jsonb_strip_nulls(perfil || $2::jsonb) WHERE id = $1 RETURNING *", [id, JSON.stringify(v.valor)]
    );
    await reconciliar(cx, c, hoje); // a meta semanal muda a sequência
    return sucesso(c.perfil);
  });
}

// ── A conversa ────────────────────────────────────────────────────────────────

export async function gravarMensagem(db, corredorId, papel, { tipo = "TEXTO", texto }) {
  await db.query("INSERT INTO papa_mensagens (corredor_id, papel, tipo, texto) VALUES ($1,$2,$3,$4)", [corredorId, papel, tipo, texto]);
}

/** As últimas mensagens dos últimos 7 dias, da mais antiga à mais nova. */
export async function ultimasMensagens(db, corredorId, limite = 20) {
  const { rows } = await db.query(
    `SELECT papel, tipo, texto, criado_em FROM papa_mensagens
     WHERE corredor_id = $1 AND criado_em > NOW() - INTERVAL '7 days' ORDER BY id DESC LIMIT $2`, [corredorId, limite]
  );
  return rows.reverse();
}

export async function mensagensNasUltimas24h(db, corredorId) {
  const { rows } = await db.query(
    "SELECT COUNT(*)::int AS n FROM papa_mensagens WHERE corredor_id = $1 AND papel = 'CORREDOR' AND criado_em > NOW() - INTERVAL '24 hours'",
    [corredorId]
  );
  return rows[0].n;
}

// ── O operador ────────────────────────────────────────────────────────────────

export async function listarCorredores(db) {
  const { rows } = await db.query("SELECT id, wa_id, nome, criado_em, ultima_em FROM papa_corredores ORDER BY ultima_em DESC LIMIT 500");
  return rows;
}

/** Exclusão de verdade, com tudo o que é da pessoa: é o pedido de "apague meus dados". */
export async function excluirCorredor(db, id) {
  const { rowCount } = await db.query("DELETE FROM papa_corredores WHERE id = $1", [id]);
  return rowCount ? sucesso({ id }) : recusa("NAO_ENCONTRADO");
}

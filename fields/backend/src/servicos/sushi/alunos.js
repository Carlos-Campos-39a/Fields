// Quem estuda: o aluno, o espelho da conversa, os cartões e o que já foi ensinado. Todo acesso é por
// aluno_id; nada aqui junta dados de duas pessoas.

import { randomBytes } from "node:crypto";
import { v4 as uuidv4 } from "uuid";
import { formaCanonicaWaId } from "../../integracoes/leschats.js";
import { CARTAO } from "../../sushi/cartao.js";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Quantas imagens antigas o histórico ainda leva ao modelo: mais que isso é custo sem ganho. */
export const ARQUIVOS_NO_HISTORICO = 3;

/** Acha ou cria. A conversa e o bot da Les Chats são regravados a cada mensagem: é por eles que a lição sai. */
export async function garantirAluno(db, { waId, nome = null, conversationId = null, botId = null }) {
  const canonico = formaCanonicaWaId(waId) ?? String(waId);
  const { rows: [a] } = await db.query(
    `INSERT INTO sushi_alunos (id, wa_id, nome, conversation_id, bot_id) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (wa_id) DO UPDATE SET nome = COALESCE(EXCLUDED.nome, sushi_alunos.nome),
       conversation_id = COALESCE(EXCLUDED.conversation_id, sushi_alunos.conversation_id),
       bot_id = COALESCE(EXCLUDED.bot_id, sushi_alunos.bot_id), ultima_em = NOW()
     RETURNING *`,
    [uuidv4(), canonico, nome ? String(nome).replace(/\s+/g, " ").trim().slice(0, 80) : null, conversationId, botId]
  );
  return a;
}

export async function gravarMensagem(db, alunoId, papel, { tipo = "TEXTO", texto, arquivo = null }) {
  await db.query("INSERT INTO sushi_mensagens (aluno_id, papel, tipo, texto, arquivo) VALUES ($1,$2,$3,$4,$5)",
    [alunoId, papel, tipo, texto, arquivo ? JSON.stringify(arquivo) : null]);
}

/** As últimas mensagens dos últimos 7 dias, da mais antiga à mais nova. */
export async function ultimasMensagens(db, alunoId, limite = 24) {
  const { rows } = await db.query(
    `SELECT papel, tipo, texto, arquivo, criado_em FROM sushi_mensagens
     WHERE aluno_id = $1 AND criado_em > NOW() - INTERVAL '7 days' ORDER BY id DESC LIMIT $2`, [alunoId, limite]
  );
  return rows.reverse();
}

export async function mensagensNasUltimas24h(db, alunoId) {
  const { rows } = await db.query(
    "SELECT COUNT(*)::int AS n FROM sushi_mensagens WHERE aluno_id = $1 AND papel = 'ALUNO' AND criado_em > NOW() - INTERVAL '24 hours'", [alunoId]
  );
  return rows[0].n;
}

/** Pausa, retoma ou muda a hora da lição diária. `hora` nula volta ao padrão. */
export async function configurarLicao(db, alunoId, { pausada, hora }) {
  if (hora !== undefined && hora !== null && !HHMM.test(hora)) return null;
  const { rows: [a] } = await db.query(
    `UPDATE sushi_alunos SET pausada = COALESCE($2, pausada), hora_licao = CASE WHEN $3 THEN $4 ELSE hora_licao END
     WHERE id = $1 RETURNING *`, [alunoId, pausada ?? null, hora !== undefined, hora ?? null]
  );
  return a ?? null;
}

/** Guarda o dado de um cartão e devolve o token que vai no link público. */
export async function criarCartao(db, alunoId, dado) {
  const conteudo = CARTAO.parse(dado);
  const token = randomBytes(16).toString("hex");
  await db.query("INSERT INTO sushi_cartoes (token, aluno_id, conteudo) VALUES ($1, $2, $3)", [token, alunoId, JSON.stringify(conteudo)]);
  return { token, conteudo };
}

export async function lerCartao(db, token) {
  const { rows } = await db.query("SELECT conteudo FROM sushi_cartoes WHERE token = $1", [token]);
  return rows[0]?.conteudo ?? null;
}

/** O que as lições já ensinaram, para não repetir: {palavras, kanji}, das mais novas para as mais antigas. */
export async function jaEnsinado(db, alunoId, limite = 120) {
  const { rows } = await db.query(
    `SELECT conteudo->'modelo'->'palavra'->>'japones' AS palavra, conteudo->'modelo'->'kanji'->>'kanji' AS kanji
     FROM sushi_licoes WHERE aluno_id = $1 ORDER BY passo DESC LIMIT $2`, [alunoId, limite]
  );
  return { palavras: rows.map((r) => r.palavra).filter(Boolean), kanji: rows.map((r) => r.kanji).filter(Boolean) };
}

/** A lição mais recente, resumida para o contexto do modelo, ou null. */
export async function ultimaLicao(db, alunoId) {
  const { rows: [l] } = await db.query("SELECT data, passo, conteudo FROM sushi_licoes WHERE aluno_id = $1 ORDER BY passo DESC LIMIT 1", [alunoId]);
  if (!l) return null;
  const m = l.conteudo?.modelo;
  return {
    data: l.data, numero: l.passo + 1, tema: l.conteudo?.tema ?? undefined,
    palavra: m?.palavra ? `${m.palavra.japones} (${m.palavra.romaji}): ${m.palavra.significado}` : undefined,
    kanji: m?.kanji ? `${m.kanji.kanji} (${m.kanji.romaji}): ${m.kanji.significado}` : undefined,
  };
}

/** Exclusão de verdade, com tudo o que é da pessoa. */
export async function excluirAluno(db, id) {
  const { rowCount } = await db.query("DELETE FROM sushi_alunos WHERE id = $1", [id]);
  return rowCount > 0;
}

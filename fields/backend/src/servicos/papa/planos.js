// O plano de treino. Ele sempre vem de fora — da tela ou do que a pessoa escreveu no chat —: nada aqui
// inventa sessão.

import { v4 as uuidv4 } from "uuid";
import { recusa, sucesso } from "../../lib/erros.js";
import { PLANO_NOVO, SESSAO_EDICAO, SESSAO_NOVA, paraColunas, validar } from "../../papa/dominio.js";
import { segundaDe } from "../../papa/metricas.js";
import { comCorredor } from "./corredores.js";
import { reconciliar } from "./panorama.js";
import { casarSoltos } from "./treinos.js";

const COLUNAS = ["data", "tipo", "distancia_m", "duracao_s", "ritmo_s", "descricao"];

async function inserirSessoes(cx, corredorId, planoId, sessoes) {
  for (const s of sessoes) {
    await cx.query(
      `INSERT INTO papa_sessoes (id, plano_id, corredor_id, ${COLUNAS.join(", ")}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [uuidv4(), planoId, corredorId, ...COLUNAS.map((k) => s[k] ?? null)]
    );
  }
}

async function planoAtivo(cx, corredorId, dados = {}) {
  const { rows: [atual] } = await cx.query("SELECT * FROM papa_planos WHERE corredor_id = $1 AND ativo", [corredorId]);
  if (!atual) {
    const { rows: [novo] } = await cx.query(
      "INSERT INTO papa_planos (id, corredor_id, nome, objetivo, prova_data) VALUES ($1,$2,$3,$4,$5) RETURNING *",
      [uuidv4(), corredorId, dados.nome ?? null, dados.objetivo ?? null, dados.prova_data ?? null]
    );
    return novo;
  }
  await cx.query("UPDATE papa_planos SET nome = COALESCE($2, nome), objetivo = COALESCE($3, objetivo), prova_data = COALESCE($4, prova_data) WHERE id = $1",
    [atual.id, dados.nome ?? null, dados.objetivo ?? null, dados.prova_data ?? null]);
  return atual;
}

/** Grava as sessões recebidas, no modo pedido (dominio.PLANO_NOVO). Devolve o que ficou valendo. */
export async function salvarPlano(db, corredorId, dados, { hoje }) {
  const v = validar(PLANO_NOVO, dados);
  if (!v.ok) return v;
  const { modo, sessoes: cruas, ...cabecalho } = v.valor;
  let sessoes = cruas.map(paraColunas);
  return comCorredor(db, corredorId, async (cx, corredor) => {
    if (modo === "NOVO") {
      // O plano novo pode começar no passado (a pessoa já está na semana 3): os antigos valem só até ele
      // começar, e o treino que cumpria uma sessão deles fica solto para casar com a nova.
      const corte = [hoje, ...sessoes.map((s) => s.data)].sort()[0];
      await cx.query("UPDATE papa_planos SET ativo = false, arquivado_em = LEAST(arquivado_em, $2) WHERE corredor_id = $1", [corredorId, corte]);
      await cx.query("UPDATE papa_treinos SET sessao_id = NULL WHERE sessao_id IN (SELECT id FROM papa_sessoes WHERE corredor_id = $1 AND data >= $2)",
        [corredorId, corte]);
    }
    const plano = await planoAtivo(cx, corredorId, cabecalho);
    let trocadas = 0;
    if (modo === "SUBSTITUIR_SEMANAS") {
      const semanas = [...new Set(sessoes.map((s) => segundaDe(s.data)))];
      // O que já foi feito fica: apagar a sessão tiraria do treino o plano que ele cumpriu.
      const { rows: atuais } = await cx.query(
        "SELECT s.id, s.data, s.tipo, t.id AS treino_id FROM papa_sessoes s LEFT JOIN papa_treinos t ON t.sessao_id = s.id AND t.deleted_at IS NULL WHERE s.plano_id = $1",
        [plano.id]
      );
      const nelas = atuais.filter((s) => semanas.includes(segundaDe(s.data)));
      const feitas = nelas.filter((s) => s.treino_id);
      const abertas = nelas.filter((s) => !s.treino_id).map((s) => s.id);
      ({ rowCount: trocadas } = await cx.query("DELETE FROM papa_sessoes WHERE id = ANY($1)", [abertas]));
      sessoes = sessoes.filter((s) => {
        const i = feitas.findIndex((f) => f.data === s.data && f.tipo === s.tipo);
        if (i >= 0) feitas.splice(i, 1);
        return i < 0;
      });
    }
    await inserirSessoes(cx, corredorId, plano.id, sessoes);
    await casarSoltos(cx, corredorId);
    const p = await reconciliar(cx, corredor, hoje);
    return sucesso({ plano: p.plano, gravadas: sessoes.length, trocadas, sessoes: p.sessoes.filter((s) => s.plano_id === plano.id) });
  });
}

export async function criarSessao(db, corredorId, dados, { hoje }) {
  const v = validar(SESSAO_NOVA, dados);
  if (!v.ok) return v;
  const r = await salvarPlano(db, corredorId, { modo: "ACRESCENTAR", sessoes: [v.valor] }, { hoje });
  return r.ok ? sucesso({ gravadas: r.valor.gravadas }) : r;
}

export async function editarSessao(db, corredorId, sessaoId, dados, { hoje }) {
  const v = validar(SESSAO_EDICAO, dados);
  if (!v.ok) return v;
  const mudou = Object.entries(paraColunas(v.valor));
  if (!mudou.length) return recusa("NADA_A_ATUALIZAR");
  return comCorredor(db, corredorId, async (cx, corredor) => {
    // As chaves vêm do esquema estrito, nunca da entrada crua.
    const { rowCount } = await cx.query(
      `UPDATE papa_sessoes SET ${mudou.map(([k], i) => `${k} = $${i + 3}`).join(", ")} WHERE id = $1 AND corredor_id = $2`,
      [sessaoId, corredorId, ...mudou.map(([, x]) => x)]
    );
    if (!rowCount) return recusa("NAO_ENCONTRADO");
    await casarSoltos(cx, corredorId);
    const p = await reconciliar(cx, corredor, hoje);
    return sucesso(p.sessoes.find((s) => s.id === sessaoId) ?? { id: sessaoId });
  });
}

export async function apagarSessao(db, corredorId, sessaoId, { hoje }) {
  return comCorredor(db, corredorId, async (cx, corredor) => {
    const { rows: [s] } = await cx.query("DELETE FROM papa_sessoes WHERE id = $1 AND corredor_id = $2 RETURNING id, data, tipo", [sessaoId, corredorId]);
    if (!s) return recusa("NAO_ENCONTRADO");
    await reconciliar(cx, corredor, hoje);
    return sucesso(s);
  });
}

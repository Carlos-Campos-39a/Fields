// O retrato do corredor: lê tudo o que é dele e devolve com as contas feitas (papa/metricas.js). É a
// MESMA fonte para a tela e para o bot, então os dois nunca dizem números diferentes.

import { recusa, sucesso } from "../../lib/erros.js";
import { avaliarConquistas } from "../../papa/conquistas.js";
import { ehCorrida } from "../../papa/dominio.js";
import {
  META_SEMANAL_PADRAO, diasSeguidos, evolucaoDeCargas, quadroDeEstacoes, recordes, resumoDaSemana, segundaDe, semanasAte, sequenciaDeSemanas, sessoesComStatus, totais, totaisPorModalidade, volumeDe,
} from "../../papa/metricas.js";

const SEMANAS_NO_GRAFICO = 12;

const COLUNAS_TREINO = `t.id, t.data, t.hora, t.tipo, t.distancia_m, t.duracao_s, t.fc_media, t.elevacao_m, t.esforco, t.sensacao,
  t.observacao, t.atividade, t.exercicios, t.estacoes, t.tenis_id, t.sessao_id, t.fora_do_plano, t.origem, t.criado_em`;

/**
 * As linhas do corredor. Do plano arquivado só valem as sessões de antes do arquivamento: o que ele
 * previa para depois deixou de ser devido.
 */
async function ler(db, id) {
  // Uma por vez: dentro da transação é um cliente só, e o pg não aceita duas consultas juntas nele.
  const linhas = async (sql) => (await db.query(sql, [id])).rows;
  const treinos = await linhas(`SELECT ${COLUNAS_TREINO} FROM papa_treinos t WHERE t.corredor_id = $1 AND t.deleted_at IS NULL ORDER BY t.data, t.criado_em`);
  const sessoes = await linhas(`SELECT s.id, s.plano_id, s.data, s.tipo, s.distancia_m, s.duracao_s, s.ritmo_s, s.descricao
    FROM papa_sessoes s JOIN papa_planos p ON p.id = s.plano_id
    WHERE s.corredor_id = $1 AND (p.ativo OR s.data < p.arquivado_em) ORDER BY s.data, s.criado_em, s.id`);
  const planos = await linhas("SELECT id, nome, objetivo, prova_data FROM papa_planos WHERE corredor_id = $1 AND ativo");
  const tenis = await linhas(`SELECT id, nome, km_inicial, limite_km, principal, aposentado FROM papa_tenis
    WHERE corredor_id = $1 ORDER BY aposentado, principal DESC, criado_em DESC`);
  const dores = await linhas(`SELECT id, parte, intensidade, nota, desde, resolvida_em FROM papa_dores
    WHERE corredor_id = $1 ORDER BY resolvida_em DESC NULLS FIRST, desde DESC`);
  const ganhas = await linhas("SELECT codigo, conquistada_em FROM papa_conquistas WHERE corredor_id = $1");
  return { treinos, sessoes, plano: planos[0] ?? null, tenis, dores, ganhas };
}

/** O tênis com o que já rodou: o inicial mais as corridas feitas com ele. */
function comKm(tenis, treinos) {
  const metros = new Map();
  for (const t of treinos) if (t.tenis_id && ehCorrida(t)) metros.set(t.tenis_id, (metros.get(t.tenis_id) ?? 0) + (t.distancia_m ?? 0));
  return tenis.map((t) => {
    const rodados = Math.round((t.km_inicial + (metros.get(t.id) ?? 0) / 1000) * 10) / 10;
    return { ...t, km: rodados, uso: t.limite_km ? rodados / t.limite_km : 0 };
  });
}

export async function lerPanorama(db, corredor, hoje) {
  const { treinos: crus, sessoes: cruas, plano, tenis, dores, ganhas } = await ler(db, corredor.id);
  const treinos = crus.map((t) => ({ ...t, volume_kg: volumeDe(t) }));
  const meta = corredor.perfil?.meta_treinos_semana ?? META_SEMANAL_PADRAO;
  const sessoes = sessoesComStatus(cruas, treinos, hoje);
  const semanas = semanasAte(hoje, { treinos, sessoes, meta });
  const sequencia = { ...sequenciaDeSemanas(semanas), dias: diasSeguidos(treinos, hoje) };
  const dados = { treinos, sessoes, semanas, sequencia, dores, totais: totais(treinos) };
  const datas = new Map(ganhas.map((g) => [g.codigo, g.conquistada_em]));
  return {
    hoje, meta, plano, treinos, sessoes, sequencia, dores, totais: dados.totais,
    semana: resumoDaSemana(segundaDe(hoje), { treinos, sessoes, meta }),
    semanas: semanas.slice(-SEMANAS_NO_GRAFICO),
    recordes: recordes(treinos),
    modalidades: totaisPorModalidade(treinos),
    exercicios: evolucaoDeCargas(treinos),
    estacoes: quadroDeEstacoes(treinos),
    conquistas: avaliarConquistas(dados).map((c) => ({ ...c, conquistada_em: datas.get(c.codigo) ?? null })),
    tenis: comKm(tenis, treinos),
  };
}

/**
 * Acerta as medalhas gravadas com as que os dados dão agora, e devolve o panorama com as `novas`. Roda
 * depois de TODA escrita (dentro da mesma transação): um treino corrigido de 50 km para 5 leva embora a
 * medalha que não era dele.
 */
export async function reconciliar(db, corredor, hoje) {
  const p = await lerPanorama(db, corredor, hoje);
  const novas = p.conquistas.filter((c) => c.ganha && !c.conquistada_em);
  const perdidas = p.conquistas.filter((c) => !c.ganha && c.conquistada_em);
  if (novas.length) {
    await db.query("INSERT INTO papa_conquistas (corredor_id, codigo, conquistada_em) SELECT $1, unnest($2::text[]), $3 ON CONFLICT DO NOTHING",
      [corredor.id, novas.map((c) => c.codigo), hoje]);
  }
  if (perdidas.length) {
    await db.query("DELETE FROM papa_conquistas WHERE corredor_id = $1 AND codigo = ANY($2)", [corredor.id, perdidas.map((c) => c.codigo)]);
  }
  for (const c of novas) c.conquistada_em = hoje;
  for (const c of perdidas) c.conquistada_em = null;
  return { ...p, novas };
}

/** O que a aba mostra de um corredor. */
export async function obterPanorama(db, id, hoje) {
  const { rows: [c] } = await db.query("SELECT id, wa_id, nome, perfil, criado_em, ultima_em FROM papa_corredores WHERE id = $1", [id]);
  return c ? sucesso({ corredor: c, ...await lerPanorama(db, c, hoje) }) : recusa("NAO_ENCONTRADO");
}

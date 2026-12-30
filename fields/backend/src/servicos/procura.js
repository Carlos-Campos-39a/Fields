// A procura geral do agente: as mesmas palavras em todos os tipos de registro, numa consulta só.
//
// "Qual era o endereço da Ana?" não diz se aquilo virou nota, comentário numa tarefa ou pauta de
// reunião. BuscarEntradas e BuscarTarefas continuam sendo as buscas com filtro (período, status);
// esta é a de quem não sabe onde está.
//
// Diferença para as duas: lá TODAS as palavras têm de aparecer; aqui basta a metade, e a ordem é por
// quantas casaram. A pergunta vem com palavra a mais ("endereço novo da Ana"), e o vazio seria lido
// como "não está guardado".
//
// Só o que está visível: excluído e escondido por pai excluído ficam de fora (para esses, a Lixeira).
// Memória só ATIVA. Nada do texto procurado vai a log.

import { sucesso } from "../lib/erros.js";
import { normalizarBusca, padroesDoTermo, sqlPalheiro, termosDaBusca } from "../lib/texto.js";
import { MEMORIA_ATIVA } from "../dominio/enums.js";
import { comentariosMigrados } from "./comentarios.js";

const TRECHO_MAX = 240;
/** Quanto do trecho fica antes da palavra achada. */
const TRECHO_ANTES = 60;

// Cada fonte: tipo, id, titulo, corpo (o que se procura além do título), contexto (onde está, para
// falar pelo nome; no comentário, o nome do alvo), quando (desempate: o mais novo primeiro) e extra (os campos próprios do tipo).
const SQL_COMENTARIOS = `
  SELECT 'COMENTARIO', c.id, NULL, c.texto, a.nome, c.criado_em,
         jsonb_build_object('alvo_tipo', c.alvo_tipo, 'alvo_id', c.alvo_id)
  FROM comentarios c
  JOIN (
    SELECT 'ENTRADA' AS tipo, id, title AS nome FROM entries WHERE deleted_at IS NULL
    UNION ALL SELECT 'REUNIAO', id, title FROM meetings WHERE deleted_at IS NULL
    UNION ALL SELECT 'TAREFA', id, name FROM tarefas_visiveis
  ) a ON a.tipo = c.alvo_tipo AND a.id = c.alvo_id
  WHERE c.deleted_at IS NULL`;

const fontes = ({ comComentarios, memoriaAtiva }) => [
  `SELECT 'ENTRADA' AS tipo, id, title AS titulo, content AS corpo, NULL AS contexto,
          updated_at AS quando,
          jsonb_build_object('tipo_entrada', type, 'data', NULLIF(date, ''), 'hora', NULLIF(time, ''), 'tags', tags) AS extra
   FROM entries WHERE deleted_at IS NULL`,
  `SELECT 'TAREFA', t.id, t.name, concat_ws(' ', t.acao, t.stakeholder), f.name || ' › ' || p.name, t.created_at,
          jsonb_build_object('status', t.status, 'coluna', t.kanban_status, 'prazo', NULLIF(t.deadline, ''))
   FROM tarefas_visiveis t JOIN frentes_visiveis f ON f.id = t.frente_id JOIN projects p ON p.id = f.project_id`,
  `SELECT 'REUNIAO', id, title, concat_ws(' ', description, must), NULL, created_at,
          jsonb_build_object('data', date, 'inicio', NULLIF(start_time, ''))
   FROM meetings WHERE deleted_at IS NULL`,
  `SELECT 'PROJETO', id, name, '', NULL, created_at, jsonb_build_object('status', status)
   FROM projects WHERE deleted_at IS NULL`,
  `SELECT 'FRENTE', f.id, f.name, '', p.name, f.created_at, '{}'::jsonb
   FROM frentes_visiveis f JOIN projects p ON p.id = f.project_id`,
  `SELECT 'MEMORIA', id, NULL, texto, NULL, criado_em, jsonb_build_object('lembrar_em', lembrar_em)
   FROM memorias WHERE status = ${memoriaAtiva}`,
  ...(comComentarios ? [SQL_COMENTARIOS] : []),
].join("\n  UNION ALL\n  ");

const CHAVE_DO_ID = Object.freeze({
  ENTRADA: "entrada_id", TAREFA: "tarefa_id", REUNIAO: "reuniao_id", PROJETO: "projeto_id",
  FRENTE: "frente_id", COMENTARIO: "comentario_id", MEMORIA: "memoria_id",
});

/**
 * O pedaço do texto em volta da primeira palavra achada. O começo da nota não serve: o que se procura
 * pode estar no fim dela, e o modelo leria um trecho sem a resposta.
 */
export function trechoEmVolta(texto, termos, max = TRECHO_MAX) {
  const t = String(texto ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  // Normaliza unidade a unidade para as posições continuarem as mesmas do texto original.
  let normal = "";
  for (let i = 0; i < t.length; i++) {
    const n = normalizarBusca(t[i]).normalize("NFC");
    normal += n.length === 1 ? n : " ";
  }
  const achadas = termos.flat().map((g) => normal.indexOf(g)).filter((i) => i >= 0);
  const inicio = Math.max(0, Math.min(achadas.length ? Math.min(...achadas) - TRECHO_ANTES : 0, t.length - max));
  const fim = inicio + max;
  return `${inicio > 0 ? "…" : ""}${t.slice(inicio, fim)}${fim < t.length ? "…" : ""}`;
}

/**
 * {palavras, resultados: [{tipo, <tipo>_id, titulo?, trecho?, onde?, palavras_achadas, …}], total,
 * ha_mais}. Ordem: mais palavras achadas; mais delas no título; mais novo.
 */
export async function procurar(db, ctx, { texto, limite = 10 } = {}) {
  const migrados = comentariosMigrados(ctx);
  // No modo legado os comentários estão em jsonb nas colunas antigas: ficam de fora, e a saída diz.
  const aviso = migrados ? {} : { comentarios_indisponiveis: true };
  const termos = termosDaBusca(texto);
  if (termos.length === 0) return sucesso({ palavras: 0, resultados: [], total: 0, ha_mais: false, ...aviso });

  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  const padroes = termos.map((t) => `${p(padroesDoTermo(t))}::text[]`);
  const contar = (coluna) => padroes.map((x) => `(${coluna} LIKE ANY(${x}))::int`).join(" + ");
  const { rows } = await db.query(
    `WITH fontes AS (
       ${fontes({ comComentarios: migrados, memoriaAtiva: p(MEMORIA_ATIVA) })}
     ), palheiros AS (
       SELECT *, ${sqlPalheiro("titulo")} AS p_titulo,
              ${sqlPalheiro("concat_ws(' ', titulo, corpo, contexto, extra->>'tags')")} AS p_tudo
       FROM fontes
     ), notas AS (
       SELECT *, ${contar("p_tudo")} AS achadas, ${contar("p_titulo")} AS no_titulo FROM palheiros
     )
     SELECT tipo, id, titulo, corpo, contexto, extra, achadas FROM notas
     WHERE achadas >= ${p(Math.ceil(termos.length / 2))}
     ORDER BY achadas DESC, no_titulo DESC, quando DESC NULLS LAST, id
     LIMIT ${p(limite + 1)}`,
    params
  );

  const resultados = rows.slice(0, limite).map((r) => {
    const { tags, ...extra } = r.extra ?? {};
    return {
      tipo: r.tipo, [CHAVE_DO_ID[r.tipo]]: r.id,
      ...(r.titulo ? { titulo: r.titulo } : {}),
      ...(r.corpo ? { trecho: trechoEmVolta(r.corpo, termos) } : {}),
      ...(r.contexto ? { onde: r.contexto } : {}),
      ...extra, ...(tags?.length ? { tags } : {}),
      palavras_achadas: r.achadas,
    };
  });
  return sucesso({
    palavras: termos.length, resultados, total: resultados.length, ha_mais: rows.length > limite, ...aviso,
  });
}

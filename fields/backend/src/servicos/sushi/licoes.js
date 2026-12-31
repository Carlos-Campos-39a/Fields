// A lição diária: quando ela é devida, como o modelo escreve a parte variável, e a gravação — lição,
// cartão, as duas linhas da fila e o passo do aluno, tudo num tx. Quem envia é envios.js.
//
// Regras de quando nasce uma lição:
//   - a primeira (passo 0) nasce assim que o aluno aparece, sem esperar a hora;
//   - as outras, passada a hora dele (ou a padrão), uma por dia;
//   - nunca com outra ainda na fila: se a janela de 24 h está fechada, a lição espera e as seguintes não
//     se acumulam atrás dela. A trilha não pula conteúdo: anda só quando a lição anterior saiu.

import { z } from "zod";
import { tx } from "../../db/pool.js";
import { log } from "../../lib/log.js";
import { agoraLocal } from "../../lib/datas.js";
import { classificarErro, corpoDaRequisicao } from "../../agente/cliente.js";
import { AVISO_ENVIADO, AVISO_ESPERANDO, AVISO_PENDENTE } from "../../dominio/enums.js";
import { etapaDe, kanaVistos } from "../../sushi/trilha.js";
import {
  LICAO_DO_MODELO, NOME_DA_FERRAMENTA, PROMPT_DA_LICAO, cartaoDaLicao, licaoDeReserva, pedidoDaLicao, textoDaLicao, validarLicao,
} from "../../sushi/licao.js";
import { criarCartao, jaEnsinado } from "./alunos.js";

const PRAZO_DA_LICAO_MS = 90_000;
const CHAMADAS_MAX = 3;
/** Depois de uma lição que o modelo não conseguiu escrever, quanto esperar para tentar de novo. */
export const ESPERA_APOS_FALHA_MS = 5 * 60_000;

const FERRAMENTA = (() => {
  const { $schema, ...input_schema } = z.toJSONSchema(LICAO_DO_MODELO);
  return Object.freeze([{ name: NOME_DA_FERRAMENTA, description: "Entrega a palavra e o kanji da lição de hoje.", input_schema }]);
})();

const erroDe = (err) => ({ erro: err?.name ?? typeof err, pg_codigo: /^[0-9A-Z]{5}$/.test(err?.code ?? "") ? err.code : undefined });

/**
 * A parte variável da lição, escrita pelo modelo e conferida. Devolve o objeto ou null (falhou: o
 * ciclo tenta de novo mais tarde). O que não confere volta ao modelo como erro da ferramenta.
 */
export async function escreverLicao({ cliente, cfg, etapa, ensinado }) {
  if (cfg.modeloFalso) return licaoDeReserva(etapa);
  const pedido = pedidoDaLicao({ etapa, kanaVistos: kanaVistos(etapa.passo), palavrasEnsinadas: ensinado.palavras, kanjiEnsinados: ensinado.kanji });
  const messages = [{ role: "user", content: [{ type: "text", text: pedido }] }];
  const fim = Date.now() + PRAZO_DA_LICAO_MS;
  for (let chamada = 1; chamada <= CHAMADAS_MAX; chamada++) {
    const restante = fim - Date.now();
    if (restante < 3000) break;
    let resp;
    try {
      resp = await cliente.criar(
        corpoDaRequisicao({ system: PROMPT_DA_LICAO, tools: FERRAMENTA, modelo: cliente.modelo, effort: cfg.effort, messages }), { timeoutMs: restante }
      );
    } catch (err) {
      log.erro("SUSHI_LICAO_LLM_ERRO", { chamada, ...classificarErro(err), erro: err?.name });
      return null;
    }
    const content = Array.isArray(resp.content) ? resp.content : [];
    const uso = content.find((b) => b?.type === "tool_use" && b.name === NOME_DA_FERRAMENTA);
    if (!uso) {
      if (resp.stop_reason === "refusal" || content.length === 0) break;
      messages.push({ role: "assistant", content }, { role: "user", content: [{ type: "text", text: `Chame ${NOME_DA_FERRAMENTA}.` }] });
      continue;
    }
    const v = validarLicao(uso.input, { etapa, kanjiEnsinados: ensinado.kanji });
    if (v.ok) return v.valor;
    const resultados = content.filter((b) => b?.type === "tool_use").map((b) => ({
      type: "tool_result", tool_use_id: b.id, is_error: true, content: b === uso ? v.erro : "Chame só uma vez.",
    }));
    messages.push({ role: "assistant", content }, { role: "user", content: resultados });
  }
  log.warn("SUSHI_LICAO_SEM_CONTEUDO", { fase: etapa.fase });
  return null;
}

const minutos = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Os alunos para quem uma lição é devida AGORA (ver as regras no topo). */
export async function alunosComLicaoDevida(db, { agora, horaPadrao }) {
  const { data, hora } = agoraLocal(agora);
  const { rows } = await db.query(
    `SELECT a.*,
            EXISTS (SELECT 1 FROM sushi_licoes l WHERE l.aluno_id = a.id AND l.data = $1) AS tem_a_de_hoje,
            EXISTS (SELECT 1 FROM sushi_envios e WHERE e.aluno_id = a.id AND e.status = ANY($2)) AS tem_na_fila,
            (SELECT MAX(e.concluido_em) FROM sushi_envios e WHERE e.aluno_id = a.id AND e.status = $3) AS ultima_entrega
     FROM sushi_alunos a
     WHERE NOT a.pausada AND a.conversation_id IS NOT NULL AND a.bot_id IS NOT NULL
     ORDER BY a.criado_em LIMIT 200`,
    [data, [AVISO_PENDENTE, AVISO_ESPERANDO], AVISO_ENVIADO]
  );
  return rows.filter((a) => {
    if (a.tem_a_de_hoje || a.tem_na_fila) return false;
    if (a.passo === 0) return true;
    // Uma lição atrasada que só saiu hoje vale como a de hoje: a próxima fica para amanhã.
    if (a.ultima_entrega && agoraLocal(a.ultima_entrega).data === data) return false;
    return minutos(hora) >= minutos(a.hora_licao ?? horaPadrao);
  });
}

/**
 * Grava a lição do aluno e a põe na fila: o texto (ordem 1) e o cartão (ordem 2). Num tx, com o aluno
 * travado: dois processos no ar durante um deploy não criam duas, e o passo só anda junto com ela.
 * Devolve true se criou.
 */
export async function gravarLicao(db, aluno, { data, etapa, modelo }) {
  const texto = textoDaLicao({ etapa, numero: aluno.passo + 1, modelo });
  const { cartao, legenda } = cartaoDaLicao({ etapa, modelo });
  return tx(db, async (c) => {
    const { rows: [atual] } = await c.query("SELECT passo, pausada FROM sushi_alunos WHERE id = $1 FOR UPDATE", [aluno.id]);
    if (!atual || atual.pausada || atual.passo !== aluno.passo) return false;
    const tema = etapa.titulo ? `${etapa.fase.toLowerCase()}: ${etapa.titulo}` : etapa.fase.toLowerCase();
    const { rows: [licao] } = await c.query(
      `INSERT INTO sushi_licoes (aluno_id, data, passo, conteudo) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING RETURNING id`, [aluno.id, data, aluno.passo, JSON.stringify({ tema, modelo })]
    );
    if (!licao) return false;
    const { token } = await criarCartao(c, aluno.id, cartao);
    const chave = `sushi:${aluno.id}:${aluno.passo}`;
    await c.query(
      `INSERT INTO sushi_envios (chave, aluno_id, licao_id, ordem, texto, cartao_token, legenda) VALUES
       ($1, $3, $4, 1, $5, NULL, NULL), ($2, $3, $4, 2, NULL, $6, $7)`,
      [`${chave}:texto`, `${chave}:cartao`, aluno.id, licao.id, texto, token, legenda]
    );
    await c.query("UPDATE sushi_alunos SET passo = passo + 1 WHERE id = $1", [aluno.id]);
    return true;
  });
}

const proximaTentativa = new Map(); // aluno_id → ms: o modelo falhou, espera antes de gastar outra chamada

/** Passo 1 do ciclo. Devolve quantas lições entraram na fila. Um aluno com problema não segura os outros. */
export async function materializar(db, { cliente, cfg, agora }) {
  let novas = 0;
  for (const aluno of await alunosComLicaoDevida(db, { agora, horaPadrao: cfg.horaLicao })) {
    if ((proximaTentativa.get(aluno.id) ?? 0) > Date.now()) continue;
    try {
      const etapa = { ...etapaDe(aluno.passo), passo: aluno.passo };
      const modelo = await escreverLicao({ cliente, cfg, etapa, ensinado: await jaEnsinado(db, aluno.id) });
      if (!modelo) { proximaTentativa.set(aluno.id, Date.now() + ESPERA_APOS_FALHA_MS); continue; }
      proximaTentativa.delete(aluno.id);
      if (await gravarLicao(db, aluno, { data: agoraLocal(agora).data, etapa, modelo })) {
        novas++;
        log.info("SUSHI_LICAO_CRIADA", { aluno_id: aluno.id, passo: aluno.passo, fase: etapa.fase });
      }
    } catch (err) {
      proximaTentativa.set(aluno.id, Date.now() + ESPERA_APOS_FALHA_MS);
      log.erro("SUSHI_ERRO", { etapa: "materializar", aluno_id: aluno.id, ...erroDe(err) });
    }
  }
  return novas;
}

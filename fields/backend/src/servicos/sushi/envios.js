// A fila da lição diária do Sushi-sensei e o ciclo que a esvazia. O desenho é o dos avisos
// (servicos/avisos.js): cada linha é alugada antes do POST, a chave da linha é a Idempotency-Key, e a
// repetição de um envio que a Les Chats já aceitou devolve a mensagem original em vez de mandar outra.
//
// Cada lição são duas linhas: o texto (ordem 1) e o cartão (ordem 2). A segunda só sai depois de a
// primeira ser aceita, para chegarem nessa ordem.
//
// Janela de 24 h fechada: a linha ESPERA. Volta a tentar a cada ESPERA_DA_JANELA_S (o aluno pode ter
// escrito para outro bot do mesmo número, e isso o Fields não vê) e na hora, quando ele escreve para o
// Sushi-sensei (liberar). Nada some calado: FALHOU fica no banco com o motivo e vai ao log.

import { log } from "../../lib/log.js";
import { AVISO_DESCARTADO, AVISO_ENVIADO, AVISO_ESPERANDO, AVISO_FALHOU, AVISO_PENDENTE } from "../../dominio/enums.js";
import { gravarMensagem } from "./alunos.js";
import { materializar } from "./licoes.js";

export const CICLO_MS = 60_000;
export const TENTATIVAS_MAX = 8;
export const ESPERA_DA_JANELA_S = 5 * 60;
const ALUGUEL_S = 120;
const LOTE = 10;
/** Texto e cartão no mesmo ciclo: a segunda passada pega o cartão que a primeira liberou. */
const PASSADAS = 2;

export const esperaEntreTentativasS = (tentativas) => Math.min(60 * 2 ** (tentativas - 1), 1800);
export const linkDoCartao = (urlPublica, token) => `${urlPublica}/api/sushi/cartao/${token}.png`;
const erroDe = (err) => ({ erro: err?.name ?? typeof err, pg_codigo: /^[0-9A-Z]{5}$/.test(err?.code ?? "") ? err.code : undefined });

async function falhar(db, l, motivo) {
  await db.query("UPDATE sushi_envios SET status = $2, motivo = $3, concluido_em = NOW() WHERE chave = $1", [l.chave, AVISO_FALHOU, motivo]);
  // O cartão sem o texto da lição não faz sentido: o que vinha depois na mesma lição não sai.
  await db.query(
    "UPDATE sushi_envios SET status = $1, motivo = 'ANTERIOR_FALHOU', concluido_em = NOW() WHERE licao_id = $2 AND ordem > $3 AND status = ANY($4)",
    [AVISO_DESCARTADO, l.licao_id, l.ordem, [AVISO_PENDENTE, AVISO_ESPERANDO]]
  );
}

/** Uma passada: aluga o que está na vez e manda. Devolve quantos a Les Chats aceitou. */
export async function entregar(db, enviador, { urlPublica }) {
  const { rows } = await db.query(
    `UPDATE sushi_envios SET tentativas = tentativas + 1, proxima_tentativa = NOW() + make_interval(secs => $2)
     WHERE chave IN (
       SELECT e.chave FROM sushi_envios e
       WHERE e.status = ANY($1) AND e.proxima_tentativa <= NOW()
         AND NOT EXISTS (SELECT 1 FROM sushi_envios a WHERE a.licao_id = e.licao_id AND a.ordem < e.ordem AND a.status <> $4)
       ORDER BY e.criado_em, e.ordem LIMIT $3 FOR UPDATE OF e SKIP LOCKED)
     RETURNING chave, aluno_id, licao_id, ordem, texto, cartao_token, legenda, tentativas, status`,
    [[AVISO_PENDENTE, AVISO_ESPERANDO], ALUGUEL_S, LOTE, AVISO_ENVIADO]
  );
  let enviados = 0;
  for (const l of rows) {
    const { rows: [aluno] } = await db.query("SELECT conversation_id, bot_id FROM sushi_alunos WHERE id = $1", [l.aluno_id]);
    const r = await enviador.enviar({
      conversationId: String(aluno.conversation_id), botId: String(aluno.bot_id), chave: l.chave,
      ...(l.cartao_token ? { imagem: { url: linkDoCartao(urlPublica, l.cartao_token), legenda: l.legenda } } : { texto: l.texto }),
    });
    const base = { chave: l.chave, tentativa: l.tentativas, http: r.http, codigo: r.codigo, erro: r.erro };
    if (r.tipo === "ENVIADA") {
      await db.query("UPDATE sushi_envios SET status = $2, mensagem_id = $3, motivo = NULL, concluido_em = NOW() WHERE chave = $1", [l.chave, AVISO_ENVIADO, r.id]);
      // A lição entra no espelho: quando o aluno perguntar "não entendi o kanji de hoje", o modelo a vê.
      await gravarMensagem(db, l.aluno_id, "SENSEI", l.texto ? { tipo: "LICAO", texto: l.texto } : { tipo: "CARTAO", texto: `[flash card enviado: ${l.legenda}]` });
      log.info("SUSHI_ENVIADO", { ...base, mensagem_id: r.id });
      enviados++;
    } else if (r.tipo === "JANELA_FECHADA") {
      // Não conta como tentativa: a espera pode durar dias.
      await db.query("UPDATE sushi_envios SET status = $2, tentativas = 0, proxima_tentativa = NOW() + make_interval(secs => $3) WHERE chave = $1",
        [l.chave, AVISO_ESPERANDO, ESPERA_DA_JANELA_S]);
      if (l.status !== AVISO_ESPERANDO) log.warn("SUSHI_ESPERANDO", { ...base, motivo: "JANELA_FECHADA" });
    } else if (r.tipo === "TENTE_DE_NOVO" && l.tentativas < TENTATIVAS_MAX) {
      await db.query("UPDATE sushi_envios SET proxima_tentativa = NOW() + make_interval(secs => $2) WHERE chave = $1", [l.chave, esperaEntreTentativasS(l.tentativas)]);
      log.warn("SUSHI_TENTAR_DE_NOVO", base);
    } else {
      await falhar(db, l, r.codigo ?? (r.http ? `HTTP_${r.http}` : "SEM_RESPOSTA"));
      log.erro("SUSHI_ENVIO_FALHOU", base);
    }
  }
  return enviados;
}

/**
 * O 201 da Les Chats é "aceitei", não "entreguei": a Meta pode recusar depois (por exemplo, se não
 * conseguir buscar o PNG). Um minuto mais tarde se confere; a recusa fica registrada.
 */
export async function conferir(db, enviador) {
  const { rows } = await db.query(
    `SELECT e.chave, e.mensagem_id, a.bot_id FROM sushi_envios e JOIN sushi_alunos a ON a.id = e.aluno_id
     WHERE e.status = $1 AND e.conferido_em IS NULL AND e.mensagem_id IS NOT NULL
       AND e.concluido_em BETWEEN NOW() - INTERVAL '1 hour' AND NOW() - INTERVAL '1 minute'
     ORDER BY e.concluido_em LIMIT $2`, [AVISO_ENVIADO, LOTE]
  );
  for (const l of rows) {
    const r = await enviador.consultar({ mensagemId: l.mensagem_id, botId: String(l.bot_id) });
    if (r.tipo !== "ENVIADA" || r.status === "PENDING") continue;
    if (r.status === "FAILED") {
      await db.query("UPDATE sushi_envios SET status = $2, motivo = 'META_RECUSOU', conferido_em = NOW() WHERE chave = $1", [l.chave, AVISO_FALHOU]);
      log.erro("SUSHI_ENVIO_FALHOU", { chave: l.chave, codigo: "META_RECUSOU", mensagem_id: l.mensagem_id });
    } else {
      await db.query("UPDATE sushi_envios SET conferido_em = NOW() WHERE chave = $1", [l.chave]);
    }
  }
}

/** O aluno escreveu: a janela abriu, e o que esperava sai no próximo ciclo. Chamado pelo webhook. */
export async function liberar(db, alunoId) {
  const { rowCount } = await db.query("UPDATE sushi_envios SET proxima_tentativa = NOW() WHERE aluno_id = $1 AND status = $2", [alunoId, AVISO_ESPERANDO]);
  return rowCount;
}

/** Um ciclo inteiro. Nunca lança: cada etapa que falha loga, e as outras seguem. */
export async function ciclo(db, { enviador, cliente, cfg, relogio = () => new Date() }) {
  const etapas = [
    ["materializar", () => materializar(db, { cliente, cfg, agora: relogio() })],
    ...Array.from({ length: PASSADAS }, () => ["entregar", () => entregar(db, enviador, cfg)]),
    ["conferir", () => conferir(db, enviador)],
  ];
  for (const [etapa, fn] of etapas) {
    try { await fn(); } catch (err) { log.erro("SUSHI_ERRO", { etapa, ...erroDe(err) }); }
  }
}

/** Liga o ciclo (server.js, depois do listen). Um ciclo lento não se sobrepõe ao seguinte. */
export function agendarSushi(db, opcoes, { intervaloMs = CICLO_MS } = {}) {
  let rodando = false;
  const rodar = async () => {
    if (rodando) return;
    rodando = true;
    try { await ciclo(db, opcoes); } finally { rodando = false; }
  };
  rodar();
  const timer = setInterval(rodar, intervaloMs);
  timer.unref?.();
  return timer;
}

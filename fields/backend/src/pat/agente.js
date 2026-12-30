// O turno da Pat: histórico da pessoa → modelo ↔ ferramentas → texto. Um laço próprio, e não o motor
// do Fields, porque lá a sessão e a fila são POR CANAL (uma pessoa só) e o prompt e as ferramentas dão
// acesso ao que é do Carlos. Aqui tudo é por contato.
//
// O histórico entre turnos é só o texto das mensagens (pat_mensagens, o mesmo espelho que a tela
// mostra); os resultados de ferramenta vivem dentro do turno, e os ids dos últimos locais indicados
// voltam pelo contexto ("me manda o cupom do primeiro").

import { log } from "../lib/log.js";
import { normalizarBusca } from "../lib/texto.js";
import { classificarErro, corpoDaRequisicao } from "../agente/cliente.js";
import { FERRAMENTAS_CLAUDE, rodarFerramenta } from "./ferramentas.js";
import { PROMPT, contextoDaMensagem } from "./prompt.js";
import { historicoDoContato, registrarInteracao, ultimasMensagens } from "../servicos/pat/contatos.js";

export const TEXTO_FALHA = "Tive um problema aqui e não consegui te responder. Pode mandar de novo daqui a pouco?";
export const TEXTO_ESGOTADO = "Essa busca demorou mais do que devia. Tenta de novo com um pedido mais direto, tipo o bairro e o que você quer comer?";
export const TEXTO_RECUSA = "Nisso eu não consigo ajudar. Quer que eu procure um restaurante ou uma festa para você?";
const PRAZO_MINIMO_MS = 3000;

// A fila por contato: duas mensagens da mesma pessoa rodam em ordem; pessoas diferentes, em paralelo.
const filas = new Map();
export function naFilaDoContato(contatoId, fn) {
  const anterior = filas.get(contatoId) ?? Promise.resolve();
  const esta = anterior.catch(() => {}).then(fn);
  filas.set(contatoId, esta);
  const limpar = () => { if (filas.get(contatoId) === esta) filas.delete(contatoId); };
  esta.then(limpar, limpar);
  return esta;
}

const bloco = (text) => ({ type: "text", text });
const textoDe = (content) => content.filter((b) => b?.type === "text").map((b) => b.text).join("\n").trim();

/** O espelho como mensagens da API: começa por `user`, e as seguidas do mesmo papel se juntam. */
export function historicoParaApi(mensagens) {
  const saida = [];
  for (const m of mensagens) {
    const role = m.papel === "PAT" ? "assistant" : "user";
    if (saida.length === 0 && role === "assistant") continue;
    if (saida.at(-1)?.role === role) saida.at(-1).content.push(bloco(m.texto));
    else saida.push({ role, content: [bloco(m.texto)] });
  }
  return saida;
}

/**
 * Os locais que a resposta CITA, na ordem em que aparecem. A ferramenta devolve cinco e a Pat escolhe
 * até três: contar os cinco como indicados mentiria no histórico da pessoa e no ranking da tela.
 */
export function locaisCitados(texto, vistos) {
  const t = normalizarBusca(texto);
  return [...vistos].map(([id, nome]) => ({ id, i: t.indexOf(normalizarBusca(nome)) }))
    .filter(({ i }) => i >= 0).sort((a, b) => a.i - b.i).map(({ id }) => id);
}

/**
 * Roda um turno. As mensagens da pessoa já estão gravadas no espelho (quem grava é a rota): o turno lê
 * o histórico e o que veio por último é o pedido. Devolve {texto, status}; não lança por falha do modelo.
 */
export async function rodarTurnoDaPat({ db, config, cliente, contato, relogio = () => new Date(), prazoFinal }) {
  const agora = relogio();
  const cfg = config.pat;
  const inicio = Date.now();
  const recentes = (await historicoDoContato(db, contato.id, { tipos: ["INDICACAO"], limite: 6 })).reverse();
  const messages = historicoParaApi(await ultimasMensagens(db, contato.id));
  const ultima = messages.at(-1);
  if (ultima?.role !== "user") throw new Error("pat: o turno precisa de uma mensagem da pessoa por último");
  ultima.content.unshift(bloco(contextoDaMensagem({ contato, agora, recentes })));

  const ctx = { db, config, contato, agora, vistos: new Map() };
  const uso = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0 };
  let ferramentas = 0;
  let chamadas = 0;
  const fechar = async (status, texto) => {
    if (status === "CONCLUIDO") {
      for (const id of locaisCitados(texto, ctx.vistos)) await registrarInteracao(db, contato.id, "INDICACAO", { localId: id });
    }
    log[status === "CONCLUIDO" ? "info" : "warn"]("PAT_TURNO", {
      contato_id: contato.id, status, chamadas, ferramentas, ...uso, duration_ms: Date.now() - inicio,
    });
    return { status, texto };
  };

  while (chamadas < cfg.maxChamadas) {
    const restante = prazoFinal - relogio().getTime();
    if (restante < PRAZO_MINIMO_MS) return fechar("ESGOTADO", TEXTO_ESGOTADO);
    chamadas++;
    let resp;
    try {
      resp = await cliente.criar(
        corpoDaRequisicao({ system: PROMPT, tools: FERRAMENTAS_CLAUDE, modelo: cliente.modelo, effort: cfg.effort, messages }),
        { timeoutMs: restante }
      );
    } catch (err) {
      const erro = classificarErro(err);
      log.erro("PAT_LLM_ERRO", { contato_id: contato.id, chamada: chamadas, ...erro, erro: err?.name });
      return erro.tipo === "PRAZO" ? fechar("ESGOTADO", TEXTO_ESGOTADO) : fechar("FALHOU", TEXTO_FALHA);
    }
    for (const k of Object.keys(uso)) uso[k] += resp.usage?.[k] ?? 0;
    const content = Array.isArray(resp.content) ? resp.content : [];
    const usos = content.filter((b) => b?.type === "tool_use");

    if (resp.stop_reason === "refusal") return fechar("RECUSADO", TEXTO_RECUSA);
    if (resp.stop_reason === "pause_turn") { messages.push({ role: "assistant", content }); continue; }
    if (resp.stop_reason === "tool_use" && usos.length) {
      const resultados = [];
      for (const u of usos) {
        ferramentas++;
        const r = await rodarFerramenta(ctx, u.name, u.input);
        resultados.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(r.resultado), ...(r.ok ? {} : { is_error: true }) });
      }
      messages.push({ role: "assistant", content }, { role: "user", content: resultados });
      continue;
    }
    // Um tool_use cortado por max_tokens não roda: o argumento pela metade não é o que o modelo quis.
    const texto = textoDe(content);
    return texto && !usos.length ? fechar("CONCLUIDO", texto) : fechar("FALHOU", TEXTO_FALHA);
  }
  return fechar("ESGOTADO", TEXTO_ESGOTADO);
}

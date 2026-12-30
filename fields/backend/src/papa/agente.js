// O turno do Papa-léguas: histórico do corredor → modelo ↔ ferramentas → texto. O mesmo desenho da Pat
// (pat/agente.js), com o prompt, as ferramentas e os dados daqui.

import { log } from "../lib/log.js";
import { hojeISO } from "../lib/datas.js";
import { classificarErro, corpoDaRequisicao } from "../agente/cliente.js";
import { FERRAMENTAS_CLAUDE, rodarFerramenta } from "./ferramentas.js";
import { PROMPT, contextoDaMensagem } from "./prompt.js";
import { ultimasMensagens } from "../servicos/papa/corredores.js";
import { lerPanorama } from "../servicos/papa/panorama.js";

export const TEXTO_FALHA = "Tropecei aqui e não consegui te responder. Pode mandar de novo daqui a pouco?";
export const TEXTO_ESGOTADO = "Demorei mais do que devia nessa. Confere na aba o que ficou gravado e me manda de novo o que faltou?";
export const TEXTO_RECUSA = "Nisso eu não consigo ajudar. Quer me contar do seu treino?";
const PRAZO_MINIMO_MS = 3000;

// A fila por corredor: duas mensagens da mesma pessoa rodam em ordem; pessoas diferentes, em paralelo.
const filas = new Map();
export function naFilaDoCorredor(id, fn) {
  const anterior = filas.get(id) ?? Promise.resolve();
  const esta = anterior.catch(() => {}).then(fn);
  filas.set(id, esta);
  const limpar = () => { if (filas.get(id) === esta) filas.delete(id); };
  esta.then(limpar, limpar);
  return esta;
}

const bloco = (text) => ({ type: "text", text });
const textoDe = (content) => content.filter((b) => b?.type === "text").map((b) => b.text).join("\n").trim();

/** O espelho como mensagens da API: começa por `user`, e as seguidas do mesmo papel se juntam. */
export function historicoParaApi(mensagens) {
  const saida = [];
  for (const m of mensagens) {
    const role = m.papel === "PAPA" ? "assistant" : "user";
    if (saida.length === 0 && role === "assistant") continue;
    if (saida.at(-1)?.role === role) saida.at(-1).content.push(bloco(m.texto));
    else saida.push({ role, content: [bloco(m.texto)] });
  }
  return saida;
}

/**
 * Roda um turno. As mensagens da pessoa já estão no espelho (quem grava é a rota). Devolve
 * {texto, status}; não lança por falha do modelo.
 */
export async function rodarTurno({ db, config, cliente, corredor, relogio = () => new Date(), prazoFinal }) {
  const agora = relogio();
  const cfg = config.papa;
  const inicio = Date.now();
  const ctx = { db, corredor, agora, hoje: hojeISO(agora) };
  const messages = historicoParaApi(await ultimasMensagens(db, corredor.id));
  const ultima = messages.at(-1);
  if (ultima?.role !== "user") throw new Error("papa: o turno precisa de uma mensagem da pessoa por último");
  ultima.content.unshift(bloco(contextoDaMensagem({ corredor, agora, panorama: await lerPanorama(db, corredor, ctx.hoje) })));

  const uso = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0 };
  let ferramentas = 0;
  let chamadas = 0;
  const fechar = (status, texto) => {
    log[status === "CONCLUIDO" ? "info" : "warn"]("PAPA_TURNO", {
      corredor_id: corredor.id, status, chamadas, ferramentas, ...uso, duration_ms: Date.now() - inicio,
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
      log.erro("PAPA_LLM_ERRO", { corredor_id: corredor.id, chamada: chamadas, ...erro, erro: err?.name });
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

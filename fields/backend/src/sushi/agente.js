// O turno do Sushi-sensei: histórico do aluno → modelo ↔ ferramentas → texto (e, às vezes, um cartão).
// O mesmo desenho do Papa-léguas (papa/agente.js), com duas diferenças: as imagens que o aluno manda
// vão ao modelo (pela Files API, como no assistente do Fields), e a resposta pode levar uma imagem.

import { log } from "../lib/log.js";
import { classificarErro, corpoDaRequisicao } from "../agente/cliente.js";
import { FERRAMENTAS_CLAUDE, rodarFerramenta } from "./ferramentas.js";
import { PROMPT, contextoDaMensagem } from "./prompt.js";
import { ARQUIVOS_NO_HISTORICO, ultimaLicao, ultimasMensagens } from "../servicos/sushi/alunos.js";

export const TEXTO_FALHA = "Tropecei aqui e não consegui te responder. Pode mandar de novo daqui a pouco?";
export const TEXTO_ESGOTADO = "Demorei mais do que devia nessa. Pode mandar de novo, de preferência em partes menores?";
export const TEXTO_RECUSA = "Nisso eu não consigo ajudar. Quer voltar ao japonês?";
const PRAZO_MINIMO_MS = 3000;
const BLOCOS_DE_ARQUIVO = ["image", "document"];

// A fila por aluno: duas mensagens da mesma pessoa rodam em ordem; pessoas diferentes, em paralelo.
const filas = new Map();
export function naFilaDoAluno(id, fn) {
  const anterior = filas.get(id) ?? Promise.resolve();
  const esta = anterior.catch(() => {}).then(fn);
  filas.set(id, esta);
  const limpar = () => { if (filas.get(id) === esta) filas.delete(id); };
  esta.then(limpar, limpar);
  return esta;
}

const bloco = (text) => ({ type: "text", text });
const textoDe = (content) => content.filter((b) => b?.type === "text").map((b) => b.text).join("\n").trim();
const arquivoValido = (a) => a && BLOCOS_DE_ARQUIVO.includes(a.bloco) && typeof a.id === "string" && a.id;

/**
 * O espelho como mensagens da API: começa por `user`, e as seguidas do mesmo papel se juntam. Só as
 * últimas ARQUIVOS_NO_HISTORICO imagens vão de verdade; as mais antigas ficam só com o texto.
 */
export function historicoParaApi(mensagens, { comArquivos = true } = {}) {
  const comArquivo = mensagens.filter((m) => m.papel === "ALUNO" && arquivoValido(m.arquivo));
  const visiveis = new Set(comArquivos ? comArquivo.slice(-ARQUIVOS_NO_HISTORICO) : []);
  const saida = [];
  for (const m of mensagens) {
    const role = m.papel === "SENSEI" ? "assistant" : "user";
    if (saida.length === 0 && role === "assistant") continue;
    const blocos = visiveis.has(m)
      ? [{ type: m.arquivo.bloco, source: { type: "file", file_id: m.arquivo.id } }, bloco(m.texto)]
      : [bloco(m.texto)];
    if (saida.at(-1)?.role === role) saida.at(-1).content.push(...blocos);
    else saida.push({ role, content: blocos });
  }
  return saida;
}

/**
 * Roda um turno. As mensagens da pessoa já estão no espelho (quem grava é a rota). Devolve
 * {texto, status, cartao}; não lança por falha do modelo. `cartao` é {token, legenda} ou null.
 */
export async function rodarTurno({ db, config, cliente, aluno, relogio = () => new Date(), prazoFinal }) {
  const agora = relogio();
  const cfg = config.sushi;
  const inicio = Date.now();
  const ctx = { db, aluno, cfg, saida: { cartao: null } };
  const espelho = await ultimasMensagens(db, aluno.id);
  const contexto = bloco(contextoDaMensagem({ aluno, agora, ultimaLicao: await ultimaLicao(db, aluno.id), horaPadrao: cfg.horaLicao }));
  const montar = (opcoes) => {
    const msgs = historicoParaApi(espelho, opcoes);
    if (msgs.at(-1)?.role !== "user") throw new Error("sushi: o turno precisa de uma mensagem da pessoa por último");
    msgs.at(-1).content.unshift(contexto);
    return msgs;
  };
  let messages = montar();
  let comArquivos = espelho.some((m) => arquivoValido(m.arquivo));

  const uso = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0 };
  let ferramentas = 0;
  let chamadas = 0;
  const fechar = (status, texto) => {
    log[status === "CONCLUIDO" ? "info" : "warn"]("SUSHI_TURNO", {
      aluno_id: aluno.id, status, chamadas, ferramentas, cartao: Boolean(ctx.saida.cartao), ...uso, duration_ms: Date.now() - inicio,
    });
    return { status, texto, cartao: status === "CONCLUIDO" ? ctx.saida.cartao : null };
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
      // Um arquivo que a API não aceita mais (expirou, formato) derrubaria todo turno seguinte: na
      // primeira chamada, tenta de novo só com os textos.
      if (erro.tipo === "REQUISICAO_400" && comArquivos && chamadas === 1) {
        log.warn("SUSHI_MIDIA_RECUSADA", { aluno_id: aluno.id });
        comArquivos = false;
        messages = montar({ comArquivos: false });
        continue;
      }
      log.erro("SUSHI_LLM_ERRO", { aluno_id: aluno.id, chamada: chamadas, ...erro, erro: err?.name });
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

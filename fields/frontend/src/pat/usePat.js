import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { avisar, camposDoErro } from "../lib/log.js";
import { formatHash } from "../lib/useHashRoute.js";

/** O href de uma seção da Pat, ou de um item dela. */
export const linkPat = (secao, id) => formatHash({ view: "pat", id: id ? `${secao}/${id}` : secao || null });

/** Veste a marca da Pat (pat.tokens.css) enquanto a tela está montada. No <html>: ver os tokens. */
export function usePatMarca(titulo = "Pat") {
  useLayoutEffect(() => {
    const raiz = document.documentElement;
    const antes = document.title;
    raiz.dataset.marca = "pat";
    document.title = titulo;
    return () => {
      delete raiz.dataset.marca;
      document.title = antes;
    };
  }, [titulo]);
}

/**
 * Lê `buscar()` ao montar, quando `chave` muda e, com `intervaloMs`, de tempos em tempos — é assim que
 * o que a pessoa fala no WhatsApp aparece aqui sem F5. Parada com a aba escondida. Uma releitura que
 * falha mantém o que está na tela; `erro` só aparece se nada carregou ainda.
 */
export function useDados(buscar, chave, intervaloMs = 0) {
  const [estado, setEstado] = useState({ chave, dados: null, erro: null });
  const buscarRef = useRef(buscar);
  buscarRef.current = buscar;
  const seq = useRef(0);

  const recarregar = useCallback(async () => {
    const minha = ++seq.current;
    try {
      const dados = await buscarRef.current();
      if (minha === seq.current) setEstado({ chave, dados, erro: null });
    } catch (erro) {
      if (minha !== seq.current) return;
      avisar("PAT_LEITURA_FALHOU", "não deu para ler da API", camposDoErro(erro));
      setEstado((e) => (e.chave === chave && e.dados ? e : { chave, dados: null, erro }));
    }
  }, [chave]);

  useEffect(() => {
    recarregar();
    if (!intervaloMs) return () => { seq.current++; };
    const t = setInterval(() => { if (!document.hidden) recarregar(); }, intervaloMs);
    return () => { seq.current++; clearInterval(t); };
  }, [recarregar, intervaloMs]);

  // Trocou a chave (outra pessoa, outro local): o que era da anterior não pisca na tela.
  const atual = estado.chave === chave;
  return { dados: atual ? estado.dados : null, erro: atual ? estado.erro : null, recarregar };
}

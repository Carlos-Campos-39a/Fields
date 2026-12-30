import { useLayoutEffect } from "react";
import { formatHash } from "../lib/useHashRoute.js";

/** O href de uma seção do Papa-léguas, ou de um item dela. */
export const linkPapa = (secao, id) => formatHash({ view: "papa", id: id ? `${secao}/${id}` : secao || null });

/** Veste a marca (papa.tokens.css) enquanto a tela está montada. No <html>: ver os tokens da Pat. */
export function usePapaMarca(titulo) {
  useLayoutEffect(() => {
    const raiz = document.documentElement;
    const antes = document.title;
    raiz.dataset.marca = "papa";
    document.title = titulo;
    return () => {
      delete raiz.dataset.marca;
      document.title = antes;
    };
  }, [titulo]);
}

const CHAVE = "fields.papa.corredor";
export function corredorSalvo() {
  try { return window.localStorage.getItem(CHAVE); } catch { return null; } // storage bloqueado: abre no primeiro
}
export function salvarCorredor(id) {
  try { window.localStorage.setItem(CHAVE, id); } catch { /* só não lembra na próxima */ }
}

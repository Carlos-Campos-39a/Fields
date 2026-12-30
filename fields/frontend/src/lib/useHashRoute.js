import { useCallback, useEffect, useRef, useState } from "react";
import { avisar } from "./log.js";

// Rota por hash. É hash, e não history API, porque o front sai estático da Vercel: um F5 em
// /projetos pediria ao servidor um arquivo que não existe, e #/projetos nunca sai do navegador.
//
//   #/              home
//   #/notas         lista de notas (no celular é a tela da lista; no desktop, o vazio do painel)
//   #/notas/:id     uma entrada aberta
//   #/cards         as entradas em cartões
//   #/projetos      #/kanban      #/agenda
//   #/pat/<seção>/<id>   a Pat (pat/PatShell.jsx): o id da rota é "seção" ou "seção/id"
//   #/papa/<seção>/<id>  o Papa-léguas (papa/PapaShell.jsx), igual
//
// No monólito a "rota" eram quatro booleanos (showHome, activeView, showCards, activeEntry) que
// se contradiziam: abrir uma nota com Projetos ativo não mostrava a nota (openEntry não mexia na
// view), e o F5 sempre voltava à home. Aqui a rota é a única verdade, e o voltar do navegador anda.

export const VIEWS = Object.freeze(["home", "notas", "cards", "projetos", "kanban", "agenda", "pat", "papa"]);

/** As vistas com casca própria: outra marca, sem o trilho nem os atalhos do Fields', e id com seção. */
export const COM_CASCA = Object.freeze(["pat", "papa"]);

// view → segmento da URL. Só "notas" e as de casca própria aceitam id.
const SEGMENTO = Object.freeze({
  home: "", notas: "notas", cards: "cards", projetos: "projetos", kanban: "kanban", agenda: "agenda", pat: "pat", papa: "papa",
});
const VIEW_DO_SEGMENTO = Object.freeze(
  Object.fromEntries(Object.entries(SEGMENTO).filter(([, s]) => s).map(([v, s]) => [s, v])),
);

const HOME = Object.freeze({ view: "home", id: null });

function decodificar(texto) {
  try {
    return decodeURIComponent(texto);
  } catch {
    return null; // %E0%A4%A sem par: não é um id que a API devolveu
  }
}

/**
 * "#/notas/abc" → {view: "notas", id: "abc"}. Pura.
 * Rota que não existe vira a home com `desconhecida: true` (e o segmento, para o log): o hook
 * normaliza a URL e diz no console o que recusou — nunca uma tela em branco muda.
 */
export function parseHash(hash) {
  const caminho = String(hash ?? "")
    .replace(/^#/, "")
    .split("?")[0]
    .replace(/^\/+|\/+$/g, "");
  if (caminho === "") return HOME;
  const [segmento, id, ...resto] = caminho.split("/");
  const view = VIEW_DO_SEGMENTO[segmento.toLowerCase()];
  if (!view) return { ...HOME, desconhecida: true, segmento };
  if (id === undefined) return { view, id: null };
  if (view === "notas" && resto.length === 0) {
    const decodificado = decodificar(id);
    if (decodificado) return { view, id: decodificado };
  }
  if (COM_CASCA.includes(view) && resto.length <= 1) {
    const partes = [id, ...resto].map(decodificar);
    if (partes.every(Boolean)) return { view, id: partes.join("/") };
  }
  // Segmento a mais (#/projetos/x) ou id ilegível: a view vale, o resto é recusado.
  return { view, id: null, desconhecida: true, segmento };
}

/** {view, id} → "#/notas/abc". Pura. View fora de VIEWS vira a home. */
export function formatHash({ view, id = null } = {}) {
  const segmento = SEGMENTO[view];
  if (segmento === undefined || segmento === "") return "#/";
  if (view === "notas" && id) return `#/notas/${encodeURIComponent(id)}`;
  if (COM_CASCA.includes(view) && id) return `#/${segmento}/${String(id).split("/").map(encodeURIComponent).join("/")}`;
  return `#/${segmento}`;
}

/** Duas rotas levam à mesma tela? (ignora as marcas de recusa) */
export function mesmaRota(a, b) {
  return a?.view === b?.view && (a?.id ?? null) === (b?.id ?? null);
}

function lerRota() {
  return typeof window === "undefined" ? HOME : parseHash(window.location.hash);
}

// ─── Voltar ──────────────────────────────────────────────────────────
// O navegador não conta se há para onde voltar DENTRO do app: history.length soma as páginas de
// fora, e um voltar às cegas saía do Fields'. Cada entrada do histórico leva então a sua posição
// em history.state ({fieldsIdx}); a primeira tela aberta nesta aba é a 0. O F5 preserva o state.

/** A posição gravada num history.state, ou null (entrada nova, ainda sem número). Pura. */
export function posicaoNoHistorico(state) {
  const idx = state?.fieldsIdx;
  return Number.isInteger(idx) && idx >= 0 ? idx : null;
}

/** Para onde o voltar vai quando não há tela anterior (link aberto direto): um nível acima. Pura. */
export function rotaAcima(rota) {
  if (rota?.view === "notas" && rota.id) return { view: "notas", id: null };
  return HOME;
}

const comPosicao = (idx) => ({ fieldsIdx: idx });

// ─── Saída segurada ──────────────────────────────────────────────────
// Uma tela com alteração NÃO SALVA (o EditForm da entrada) registra uma guarda enquanto estiver
// suja. Com guarda, trocar de rota não acontece na hora: o shell pergunta e só segue se o Carlos
// descartar. Antes, clicar outra entrada na lista (ou anterior/próxima, ou uma vista) desmontava o
// formulário e a edição sumia sem aviso nenhum.
//
// Registro de MÓDULO, e não contexto: há uma rota por aba, e quem segura (o formulário, fundo na
// árvore) fica longe de tudo o que navega — a lista, o topo, a barra inferior, o voltar do navegador.
const guardas = new Set();

/** Alguma tela está segurando a saída? */
export function saidaSegurada() {
  return guardas.size > 0;
}

/** Registra uma guarda; devolve a função que a solta. Soltar duas vezes não faz mal. */
export function segurarSaida() {
  const guarda = {};
  guardas.add(guarda);
  return () => {
    guardas.delete(guarda);
  };
}

/**
 * Enquanto `ativa`, trocar de rota pede confirmação (o ConfirmDialog do App) e fechar ou recarregar
 * a aba pede a do navegador (beforeunload — o texto dela é do navegador, não nosso).
 */
export function useGuardaDeSaida(ativa) {
  useEffect(() => {
    if (!ativa) return undefined;
    const soltar = segurarSaida();
    const aoDescarregar = (e) => {
      e.preventDefault();
      e.returnValue = ""; // Chrome < 119 só mostra o aviso com returnValue
    };
    window.addEventListener("beforeunload", aoDescarregar);
    return () => {
      soltar();
      window.removeEventListener("beforeunload", aoDescarregar);
    };
  }, [ativa]);
}

/**
 * { rota: {view, id}, navegar(destino, {substituir}), voltar(), voltando, saidaPendente,
 *   confirmarSaida(), ficar() }.
 * `voltar()` anda para a tela anterior DO APP; sem uma, sobe um nível (rotaAcima). `voltando` diz
 * se a rota atual chegou por voltar/avançar (a rolagem volta para onde estava) e `posicao` é a
 * posição dela no histórico.
 * `destino` é {view, id} ou um hash pronto. `substituir` troca a entrada do histórico em vez de
 * empilhar (redirecionamento, item excluído).
 *
 * Com a saída segurada (useGuardaDeSaida), a troca vira `saidaPendente: true` e espera:
 * `confirmarSaida()` segue para o destino, `ficar()` desiste. Quem mostra a pergunta é o App.
 */
export function useHashRoute() {
  const [rota, setRota] = useState(lerRota);
  const rotaRef = useRef(rota);
  rotaRef.current = rota;
  const [pendente, setPendente] = useState(null); // {hash, substituir} ou {voltar: true}
  const [passo, setPasso] = useState(() => ({
    posicao: posicaoNoHistorico(typeof window === "undefined" ? null : window.history.state) ?? 0,
    voltando: false,
  }));
  const passoRef = useRef(passo);
  passoRef.current = passo;
  const pendenteRef = useRef(null);
  pendenteRef.current = pendente;
  // A próxima hashchange já foi confirmada pelo Carlos: passa mesmo com a guarda ainda montada (o
  // formulário só desmonta DEPOIS que a rota troca).
  const liberada = useRef(false);

  const segurar = useCallback((hash, substituir, origem) => {
    avisar("SAIDA_SEGURADA", "troca de rota com alteração não salva; pedindo confirmação", {
      origem,
      destino: parseHash(hash).view,
    });
    setPendente({ hash, substituir });
  }, []);

  // A primeira tela ganha número; as outras, quando chegam (aoMudar).
  useEffect(() => {
    if (posicaoNoHistorico(window.history.state) === null) {
      window.history.replaceState(comPosicao(passoRef.current.posicao), "");
    }
  }, []);

  // Um passo para trás que cai na MESMA tela (a repetição que a guarda de saída deixa, abaixo) não
  // dispara hashchange: o clique em Voltar parecia não fazer nada. Anda mais um.
  useEffect(() => {
    const aoAndar = () => {
      const idx = posicaoNoHistorico(window.history.state);
      if (idx === null || idx >= passoRef.current.posicao || !mesmaRota(lerRota(), rotaRef.current)) return;
      const proximo = { posicao: idx, voltando: true };
      passoRef.current = proximo;
      setPasso(proximo);
      if (idx > 0) window.history.back();
      else liberada.current = false;
    };
    window.addEventListener("popstate", aoAndar);
    return () => window.removeEventListener("popstate", aoAndar);
  }, []);

  useEffect(() => {
    const aoMudar = () => {
      if (liberada.current) {
        liberada.current = false;
      } else if (saidaSegurada() && !mesmaRota(lerRota(), rotaRef.current)) {
        // Link <a href="#/…">, voltar/avançar e hash digitado chegam com a URL JÁ trocada: ela
        // volta para a da tela (sem empilhar; a rota em estado nem chegou a mudar) e o destino
        // espera a confirmação. Custo aceito: o histórico fica com a tela atual repetida (link)
        // ou perde o passo anterior (voltar) — um passo de histórico vale menos que a edição.
        const destino = window.location.hash || "#/";
        const idx = posicaoNoHistorico(window.history.state) ?? passoRef.current.posicao + 1;
        window.history.replaceState(comPosicao(idx), "", formatHash(rotaRef.current));
        const parado = { posicao: idx, voltando: false };
        passoRef.current = parado;
        setPasso(parado);
        segurar(destino, false, "url");
        return;
      }
      const conhecida = posicaoNoHistorico(window.history.state);
      const posicao = conhecida ?? passoRef.current.posicao + 1;
      if (conhecida === null) window.history.replaceState(comPosicao(posicao), "");
      const proximo = { posicao, voltando: conhecida !== null };
      passoRef.current = proximo;
      setPasso(proximo);
      setRota(lerRota());
    };
    window.addEventListener("hashchange", aoMudar);
    return () => window.removeEventListener("hashchange", aoMudar);
  }, [segurar]);

  // Rota recusada: diz o quê (só o segmento — o resto pode ser qualquer coisa colada na barra) e
  // reescreve a URL para a rota canônica, sem empilhar histórico.
  useEffect(() => {
    if (!rota.desconhecida) return;
    avisar("ROTA_DESCONHECIDA", "hash fora das rotas conhecidas; normalizado", {
      segmento: rota.segmento ?? null,
      usada: rota.view,
    });
    const canonica = { view: rota.view, id: rota.id };
    window.history.replaceState(window.history.state, "", formatHash(canonica));
    setRota(canonica);
  }, [rota]);

  // Sem guarda (ou já confirmada): troca de fato.
  const ir = useCallback((hash, substituir) => {
    const atual = window.location.hash || "#/";
    if (hash === atual) return;
    if (substituir) {
      // replaceState não dispara hashchange: o estado acompanha à mão.
      window.history.replaceState(comPosicao(passoRef.current.posicao), "", hash);
      setRota(parseHash(hash));
    } else {
      liberada.current = saidaSegurada();
      window.location.hash = hash; // dispara hashchange → setRota
    }
  }, []);

  const navegar = useCallback((destino, { substituir = false } = {}) => {
    const hash = typeof destino === "string" ? destino : formatHash(destino);
    const atual = window.location.hash || "#/";
    if (hash === atual) return;
    if (saidaSegurada()) {
      segurar(hash, substituir, "navegar");
      return;
    }
    ir(hash, substituir);
  }, [ir, segurar]);

  // Sem guarda (ou já confirmada): volta de fato.
  const andarParaTras = useCallback(() => {
    if (passoRef.current.posicao > 0) {
      liberada.current = saidaSegurada();
      window.history.back();
    } else {
      ir(formatHash(rotaAcima(rotaRef.current)), true);
    }
  }, [ir]);

  const voltar = useCallback(() => {
    if (saidaSegurada()) {
      avisar("SAIDA_SEGURADA", "voltar com alteração não salva; pedindo confirmação", { origem: "voltar" });
      setPendente({ voltar: true });
      return;
    }
    andarParaTras();
  }, [andarParaTras]);

  const confirmarSaida = useCallback(() => {
    const p = pendenteRef.current;
    setPendente(null);
    if (p?.voltar) andarParaTras();
    else if (p) ir(p.hash, p.substituir);
  }, [ir, andarParaTras]);

  const ficar = useCallback(() => setPendente(null), []);

  return { rota, navegar, voltar, ...passo, saidaPendente: pendente !== null, confirmarSaida, ficar };
}

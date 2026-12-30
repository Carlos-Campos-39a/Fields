import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { useSair } from "./auth/useSair.js";
import { ConfirmDialog, useToast } from "./ui/index.js";
import { acaoDoTeclado, ehCampo } from "./lib/atalhos.js";
import { useOntologia } from "./lib/ontologia.js";
import { useEhMobile } from "./lib/useEhMobile.js";
import { useFalha } from "./lib/useFalha.js";
import { COM_CASCA, formatHash, useHashRoute } from "./lib/useHashRoute.js";
import { AgendaView } from "./agenda/AgendaView.jsx";
import { CardsView } from "./entries/CardsView.jsx";
import { EntryEmpty } from "./entries/EntryEmpty.jsx";
import { EntryPage } from "./entries/EntryPage.jsx";
import { HomePage } from "./home/HomePage.jsx";
import { InputBar } from "./home/InputBar.jsx";
import { KanbanView } from "./kanban/KanbanView.jsx";
import { Atalhos } from "./layout/Atalhos.jsx";
import { MobileNav } from "./layout/MobileNav.jsx";
import { Paleta } from "./layout/Paleta.jsx";
import { Sidebar } from "./layout/Sidebar.jsx";
import { TopBar } from "./layout/TopBar.jsx";
import { Trilho } from "./layout/Trilho.jsx";
import { VISTAS } from "./layout/vistas.js";
import { PapaShell } from "./papa/PapaShell.jsx";
import { PatShell } from "./pat/PatShell.jsx";
import { ProjectsView } from "./projects/ProjectsView.jsx";
import { useTema } from "./theme/useTema.js";
import styles from "./App.module.css";

/**
 * A casca do Fields'. Guarda só o que é de verdade global — a lista de entradas com o filtro e a
 * busca (a barra lateral, os cartões e o anterior/próxima leem dela) — e escolhe a tela
 * pela rota (lib/useHashRoute.js). Cada tela mora na sua pasta e cuida do próprio estado.
 *
 *   desktop  o Trilho em todas as telas + (nas notas) a coluna da lista + o painel (topo, conteúdo da
 *            rota, caixa de captura em #/notas)
 *   celular  UMA coisa por vez + a MobileNav embaixo: #/notas é a lista (a coluna em largura cheia)
 *            com a caixa de captura, #/notas/:id e as outras vistas são o painel.
 *   #/pat e #/papa   a exceção: outra marca, com a própria casca. Sem trilho, barra nem atalhos do Fields';
 *            daqui só a rota e a guarda de saída.
 *
 * Toda troca de rota passa pela guarda de saída (useHashRoute): com uma edição não salva aberta,
 * o diálogo daqui pergunta antes — a lista, o topo e a barra inferior não precisam saber disso.
 * Os atalhos (lib/atalhos.js) e a busca (layout/Paleta.jsx) usam o mesmo navegar e o mesmo voltar,
 * então uma edição aberta pergunta antes também ali.
 */
export default function App() {
  const { rota, navegar, voltar, voltando, posicao, saidaPendente, confirmarSaida, ficar } = useHashRoute();
  const ehMobile = useEhMobile();
  const toast = useToast();
  const falha = useFalha();
  const { rotulo } = useOntologia();
  const { sair } = useSair();
  const { preferencia, setPreferencia } = useTema();
  const [entries, setEntries]       = useState([]);
  const [filtro, setFiltro]         = useState("all");
  const [busca, setBusca]           = useState("");
  const [carregando, setCarregando] = useState(true);
  const consulta = useRef({ filtro, busca });
  consulta.current = { filtro, busca };
  const seq = useRef(0);
  const jaCarregou = useRef(false);
  const conteudoRef = useRef(null);

  // A lista de entradas com o filtro e a busca correntes. Só a resposta da ÚLTIMA ida pinta a
  // lista: uma busca lenta que voltasse depois da seguinte mostraria o resultado errado.
  const carregar = useCallback(async () => {
    const minha = ++seq.current;
    const { filtro: type, busca: search } = consulta.current;
    try {
      const { entries: e } = await api.getEntries({ type, search });
      if (minha === seq.current) setEntries(e ?? []);
    } catch (err) {
      if (minha === seq.current) falha("ENTRADAS_LEITURA_FALHOU", "Não foi possível carregar as entradas.", err);
    } finally {
      jaCarregou.current = true;
      if (minha === seq.current) setCarregando(false);
    }
  }, [falha]);

  // Filtro e busca recarregam com 250 ms de folga (uma ida por pausa, não por tecla). A primeira
  // carga vai na hora — no monólito eram duas idas no boot (loadAll() e o debounce).
  useEffect(() => {
    const t = setTimeout(carregar, jaCarregou.current ? 250 : 0);
    return () => clearTimeout(t);
  }, [filtro, busca, carregar]);

  // Trocou de tela: o conteúdo começa do topo. Voltou: começa de onde estava. As vistas buscam os
  // dados ao montar, então a altura pode demorar; tenta por um instante, até caber ou até a pessoa
  // rolar por conta própria.
  const rolagens = useRef(new Map());
  const chaveDaTela = `${posicao} ${formatHash(rota)}`;
  const chaveRef = useRef(chaveDaTela);
  useLayoutEffect(() => {
    chaveRef.current = chaveDaTela;
    const el = conteudoRef.current;
    const alvo = voltando ? (rolagens.current.get(chaveDaTela) ?? 0) : 0;
    if (!el) return undefined;
    el.scrollTop = alvo;
    if (el.scrollTop >= alvo - 1) return undefined;
    const fim = Date.now() + 1500;
    let quadro;
    const parar = () => cancelAnimationFrame(quadro);
    const tentar = () => {
      el.scrollTop = alvo;
      if (el.scrollTop < alvo - 1 && Date.now() < fim) quadro = requestAnimationFrame(tentar);
    };
    quadro = requestAnimationFrame(tentar);
    el.addEventListener("wheel", parar, { passive: true });
    el.addEventListener("touchstart", parar, { passive: true });
    return () => {
      parar();
      el.removeEventListener("wheel", parar);
      el.removeEventListener("touchstart", parar);
    };
  }, [chaveDaTela, voltando]);

  // Saiu da home: a lista relê. O chat avisa o que o agente escreveu (onDadosMudaram), mas a escrita
  // que ele não viu terminar — ou a que veio pelo WhatsApp enquanto a home estava aberta — só
  // aparece assim, sem F5.
  const viewAnterior = useRef(rota.view);
  useEffect(() => {
    const antes = viewAnterior.current;
    viewAnterior.current = rota.view;
    if (antes === "home" && rota.view !== "home" && jaCarregou.current) carregar();
  }, [rota.view, carregar]);

  function aoCriar(entry) {
    setEntries((prev) => [entry, ...prev]);
    toast.show({ message: `Salvo como ${rotulo("tipo_entrada", entry.type, { capitalizar: false }) || "entrada"}`, tone: "success" });
    carregar();
  }

  const aoAtualizar = useCallback((entry) => {
    setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, ...entry } : e)));
  }, []);

  const tirarEntrada = useCallback((id) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
  }, []);

  const abrirEntrada = useCallback((entry) => navegar({ view: "notas", id: entry.id }), [navegar]);

  // Foco pedido numa caixa que talvez ainda não esteja montada (a rota troca primeiro): fica
  // guardado até ela atender. {alvo: "composer" | "captura", texto?}
  const [focoPedido, setFocoPedido] = useState(null);
  const atenderFoco = useCallback(() => setFocoPedido(null), []);
  const [janela, setJanela] = useState(null); // "paleta" | "ajuda"
  const fecharJanela = useCallback(() => setJanela(null), []);
  const abrirBusca = useCallback(() => setJanela("paleta"), []);
  const abrirAjuda = useCallback(() => setJanela("ajuda"), []);

  const conversar = (texto) => {
    setFocoPedido({ alvo: "composer", texto });
    navegar({ view: "home" });
  };
  const novaNota = () => {
    setFocoPedido({ alvo: "captura" });
    // No desktop a caixa já está em toda tela de notas; no celular, só na da lista.
    if (rota.view !== "notas" || (ehMobile && rota.id)) navegar({ view: "notas" });
  };

  // "Continuar editando" no diálogo da saída: o atalho que levou até ele foi desistido junto — senão
  // o foco pendente esperaria a próxima visita àquela tela e roubaria o cursor lá.
  const ficarNaTela = useCallback(() => {
    setFocoPedido(null);
    ficar();
  }, [ficar]);

  const { view, id } = rota;
  const idx = id ? entries.findIndex((e) => e.id === id) : -1;
  const entradaDaLista = idx >= 0 ? entries[idx] : null;

  const anteriorId = idx > 0 ? entries[idx - 1].id : null;
  const proximaId = idx >= 0 && idx < entries.length - 1 ? entries[idx + 1].id : null;

  const comCasca = COM_CASCA.includes(view);
  const mostrarSidebar = ehMobile ? view === "notas" && !id : view === "notas" || view === "cards";
  const mostrarPainel = view === "home" || !ehMobile || view !== "notas" || Boolean(id);
  const mostrarCaptura = view === "notas" && (!ehMobile || !id);

  const acoes = {
    paleta: abrirBusca,
    ajuda: abrirAjuda,
    conversar: () => conversar(),
    nova: novaNota,
    voltar,
    // Folhear não empilha histórico: o Voltar sai da nota, em vez de refazer o caminho nota a nota.
    anterior: () => anteriorId && navegar({ view: "notas", id: anteriorId }, { substituir: true }),
    proxima: () => proximaId && navegar({ view: "notas", id: proximaId }, { substituir: true }),
    ...Object.fromEntries(VISTAS.map((v) => [v.view, () => navegar({ view: v.view })])),
  };
  const acoesRef = useRef(acoes);
  acoesRef.current = acoes;

  // Com um diálogo ou um popover ([data-lado], ui/Popover) aberto, o teclado é dele.
  useEffect(() => {
    if (comCasca) return undefined;
    const aoTeclar = (e) => {
      if (e.defaultPrevented) return;
      const acao = acaoDoTeclado(e, { emCampo: ehCampo(e.target) });
      if (!acao || document.querySelector("dialog[open], [data-lado]")) return;
      e.preventDefault(); // nem o Ctrl+K do navegador, nem a letra na caixa que acabou de ganhar o foco
      acoesRef.current[acao]();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [comCasca]);

  const comandos = [
    { id: "conversar", rotulo: "Conversar com o Fields", termos: "chat perguntar assistente", icone: "message", tecla: "C", executar: () => conversar() },
    { id: "nova", rotulo: "Nova nota", termos: "criar anotar evento lembrete", icone: "plus", tecla: "N", executar: novaNota },
    ...VISTAS.map((v, i) => ({
      id: v.view, rotulo: v.label, termos: "ir abrir", icone: v.icone, tecla: String(i + 1), executar: () => navegar({ view: v.view }),
    })),
    { id: "cards", rotulo: "Notas em cards", icone: "grid", executar: () => navegar({ view: "cards" }) },
    preferencia === "dark"
      ? { id: "tema", rotulo: "Usar tema claro", termos: "cor aparencia", icone: "sun", executar: () => setPreferencia("light") }
      : { id: "tema", rotulo: "Usar tema escuro", termos: "cor aparencia", icone: "moon", executar: () => setPreferencia("dark") },
    ...(ehMobile ? [] : [{ id: "ajuda", rotulo: "Atalhos do teclado", termos: "ajuda", icone: "keyboard", tecla: "?", executar: abrirAjuda }]),
    { id: "sair", rotulo: "Sair", termos: "logout", icone: "log-out", executar: sair },
  ];

  let conteudo = null;
  if (view === "home") {
    conteudo = (
      <HomePage
        voltar={posicao > 0 ? voltar : null}
        onCreated={aoCriar}
        onDadosMudaram={carregar}
        pedirFoco={focoPedido?.alvo === "composer" ? focoPedido : null}
        aoAtenderFoco={atenderFoco}
      />
    );
  } else if (view === "notas") {
    conteudo = id ? (
      <EntryPage
        id={id}
        resumo={entradaDaLista}
        onAtualizada={aoAtualizar}
        onTirar={tirarEntrada}
        onRecarregar={carregar}
        navegar={navegar}
      />
    ) : (
      <EntryEmpty />
    );
  } else if (view === "cards") {
    conteudo = <CardsView entries={entries} onOpen={abrirEntrada} carregando={carregando} />;
  } else if (view === "projetos") {
    conteudo = <ProjectsView />;
  } else if (view === "kanban") {
    conteudo = <KanbanView />;
  } else if (view === "agenda") {
    conteudo = <AgendaView />;
  } else if (view === "pat") {
    conteudo = <PatShell rota={rota} navegar={navegar} />;
  } else if (view === "papa") {
    conteudo = <PapaShell rota={rota} navegar={navegar} />;
  }

  const captura = mostrarCaptura && (
    <InputBar
      onCreated={aoCriar}
      bordered
      pedirFoco={focoPedido?.alvo === "captura" ? focoPedido : null}
      aoAtenderFoco={atenderFoco}
    />
  );

  return (
    <div className={styles.casca}>
      <div className={styles.area}>
        {!ehMobile && !comCasca && <Trilho rota={rota} onBuscar={abrirBusca} onAtalhos={abrirAjuda} />}
        {mostrarSidebar && (
          <Sidebar
            ehMobile={ehMobile}
            rota={rota}
            navegar={navegar}
            voltar={voltar}
            onBuscar={abrirBusca}
            busca={busca}
            onBusca={setBusca}
            filtro={filtro}
            onFiltro={setFiltro}
            entries={entries}
            carregando={carregando}
          />
        )}

        {mostrarPainel && (
          <main className={styles.painel}>
            {view !== "home" && !comCasca && (
              <TopBar
                ehMobile={ehMobile}
                rota={rota}
                navegar={navegar}
                voltar={voltar}
                onBuscar={abrirBusca}
                entrada={entradaDaLista}
                anteriorId={anteriorId}
                proximaId={proximaId}
              />
            )}
            <div
              ref={conteudoRef}
              className={styles.conteudo}
              onScroll={(e) => {
                if (e.target === e.currentTarget) rolagens.current.set(chaveRef.current, e.currentTarget.scrollTop);
              }}
            >
              {conteudo}
            </div>
            {!ehMobile && captura}
          </main>
        )}
      </div>

      {ehMobile && captura}
      {ehMobile && !comCasca && <MobileNav rota={rota} navegar={navegar} onBuscar={abrirBusca} />}

      {janela === "paleta" && (
        <Paleta
          comandos={comandos}
          onNota={(notaId) => navegar({ view: "notas", id: notaId })}
          onPerguntar={conversar}
          onClose={fecharJanela}
        />
      )}
      {janela === "ajuda" && <Atalhos onClose={fecharJanela} />}

      {/* O mesmo texto do Cancelar do EditForm: é a mesma perda, por outra porta. */}
      <ConfirmDialog
        open={saidaPendente}
        tone="danger"
        title="Descartar as alterações?"
        description="O que você mudou nesta entrada ainda não foi salvo."
        confirmLabel="Descartar"
        cancelLabel="Continuar editando"
        onConfirm={confirmarSaida}
        onCancel={ficarNaTela}
      />
    </div>
  );
}

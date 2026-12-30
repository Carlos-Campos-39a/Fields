import { Button, Icon, IconButton } from "../ui/index.js";
import styles from "./TopBar.module.css";

/**
 * Barra do topo do painel, fora da home: Voltar sempre no mesmo lugar, o título da entrada aberta, e
 * o que só vale para as notas (Lista/Cards e anterior/próxima). Projetos, Kanban e Agenda trazem o
 * próprio título na página; repetir aqui dizia duas vezes a mesma coisa.
 * `entrada` é a linha da lista da entrada aberta (pode faltar: entrada fora do filtro atual).
 */
export function TopBar({ ehMobile, rota, navegar, voltar, onBuscar, entrada, anteriorId, proximaId }) {
  const entradaAberta = rota.view === "notas" && Boolean(rota.id);
  const emCards = rota.view === "cards";
  const mostrarExibicao = (rota.view === "notas" || emCards) && !entradaAberta;
  const titulo = entradaAberta ? entrada?.title?.trim() || "" : mostrarExibicao ? "Notas" : "";

  return (
    <header className={styles.barra}>
      <Button variant="ghost" size="sm" className={styles.voltar} title="Voltar (V)" icon={<Icon name="arrow-left" />} onClick={voltar}>
        Voltar
      </Button>

      <span className={styles.titulo}>{titulo}</span>

      {mostrarExibicao && (
        <div role="group" aria-label="Exibição das notas" className={styles.exibicao}>
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={!emCards}
            className={styles.opcao}
            icon={<Icon name="note" size={14} />}
            onClick={() => { if (emCards) navegar({ view: "notas" }); }}
          >
            Lista
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={emCards}
            className={styles.opcao}
            icon={<Icon name="grid" size={14} />}
            onClick={() => { if (!emCards) navegar({ view: "cards" }); }}
          >
            Cards
          </Button>
        </div>
      )}

      {entradaAberta && (
        <div className={styles.passos}>
          <IconButton
            aria-label="Nota anterior"
            title="Nota anterior (K)"
            disabled={!anteriorId}
            onClick={() => navegar({ view: "notas", id: anteriorId }, { substituir: true })}
          >
            <Icon name="chevron-left" />
          </IconButton>
          <IconButton
            aria-label="Próxima nota"
            title="Próxima nota (J)"
            disabled={!proximaId}
            onClick={() => navegar({ view: "notas", id: proximaId }, { substituir: true })}
          >
            <Icon name="chevron-right" />
          </IconButton>
        </div>
      )}

      {/* A lista de notas já tem o próprio campo de busca logo abaixo. */}
      {ehMobile && !(rota.view === "notas" && !entradaAberta) && (
        <IconButton aria-label="Buscar" onClick={onBuscar}>
          <Icon name="search" />
        </IconButton>
      )}
    </header>
  );
}

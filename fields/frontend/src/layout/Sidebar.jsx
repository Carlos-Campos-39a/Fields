import { useState } from "react";
import { Button, Icon } from "../ui/index.js";
import { EntryList } from "../entries/EntryList.jsx";
import { ehLingua } from "../components/tipoEntrada.js";
import { useOntologia } from "../lib/ontologia.js";
import { TopBar } from "./TopBar.jsx";
import styles from "./Sidebar.module.css";

/**
 * A coluna das notas (#/notas e #/cards): busca, filtros de tipo e a lista. No celular ela É a tela
 * de #/notas (largura cheia, com Voltar em cima). As vistas moram no Trilho e na MobileNav.
 * Os filtros de tipo vêm da ontologia (enums.tipo_entrada): os de língua (lang_*) formam o submenu
 * "Línguas". "all" e "pinned" são parâmetros do GET /api/entries, não valores de enum.
 */
export function Sidebar({ ehMobile, rota, navegar, voltar, onBuscar, busca, onBusca, filtro, onFiltro, entries, carregando }) {
  const { enums, rotulo } = useOntologia();
  const [showLangMenu, setShowLangMenu] = useState(false);
  const linguas = enums.tipo_entrada.filter(ehLingua);
  const filtros = [
    { key: "all", label: "Tudo" },
    ...enums.tipo_entrada.filter((t) => !ehLingua(t)).map((t) => ({ key: t, label: rotulo("tipo_entrada", t) })),
    { key: "pinned", label: "Fixados", icone: "pin" },
  ];
  const isLang = linguas.includes(filtro);
  const linguasAbertas = showLangMenu || isLang;
  const ativaId = rota.view === "notas" ? rota.id : null;

  // Botão de filtro: o primitivo Button (ghost, sm) com aria-pressed; o "ligado" é do CSS.
  const filtroBtn = (key, label, aoClicar, icone) => (
    <Button
      key={key}
      variant="ghost"
      size="sm"
      aria-pressed={filtro === key}
      className={`${styles.chip} ${filtro === key ? styles.chipLigado : ""}`}
      icon={icone ? <Icon name={icone} size={12} /> : undefined}
      onClick={aoClicar}
    >
      {label}
    </Button>
  );

  const Raiz = ehMobile ? "section" : "aside";

  return (
    <Raiz className={`${styles.barra} ${ehMobile ? styles.cheia : ""}`} aria-label={ehMobile ? "Notas" : "Lista de notas"}>
      {ehMobile && (
        <TopBar ehMobile rota={rota} navegar={navegar} voltar={voltar} onBuscar={onBuscar} />
      )}

      <div className={styles.ferramentas}>
        <div className={styles.busca}>
          <Icon name="search" size={14} className={styles.lupa} />
          <input
            type="search"
            aria-label="Buscar entradas"
            value={busca}
            onChange={e => onBusca(e.target.value)}
            placeholder="Buscar…"
            className={styles.campoBusca}
          />
        </div>

        <div role="group" aria-label="Filtrar por tipo" className={styles.filtros}>
          {filtros.map(f => filtroBtn(f.key, f.label, () => { onFiltro(f.key); setShowLangMenu(false); }, f.icone))}
          {linguas.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={linguasAbertas}
              className={`${styles.chip} ${isLang ? styles.chipLigado : ""}`}
              iconRight={<Icon name="chevron-down" size={12} className={`${styles.seta} ${linguasAbertas ? styles.setaAberta : ""}`} />}
              onClick={() => { setShowLangMenu(v => !v); if (!isLang) onFiltro("all"); }}
            >
              Línguas
            </Button>
          )}
        </div>
        {linguasAbertas && (
          <div role="group" aria-label="Línguas" className={styles.filtros}>
            {linguas.map(l => filtroBtn(l, rotulo("tipo_entrada", l), () => { onFiltro(l); setShowLangMenu(true); }))}
          </div>
        )}
      </div>

      <EntryList
        entries={entries}
        carregando={carregando}
        ativaId={ativaId}
        onOpen={(e) => navegar({ view: "notas", id: e.id })}
      />
    </Raiz>
  );
}

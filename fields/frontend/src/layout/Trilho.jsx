import { Icon, Logo } from "../ui/index.js";
import { useSair } from "../auth/useSair.js";
import { rotuloDoAtalho } from "../lib/atalhos.js";
import { formatHash } from "../lib/useHashRoute.js";
import { ThemeToggle } from "./ThemeToggle.jsx";
import { VISTAS, vistaAtiva } from "./vistas.js";
import styles from "./Trilho.module.css";

/**
 * O trilho do desktop: a mesma coluna estreita em TODAS as telas, home inclusive. Em cima, a marca e
 * as vistas (links: abrem em outra aba, o leitor de tela diz "página atual"); embaixo, a busca, o
 * tema e o Sair. No celular quem faz esse papel é a MobileNav.
 */
export function Trilho({ rota, onBuscar, onAtalhos }) {
  const { sair, saindo } = useSair();
  return (
    <div className={styles.trilho}>
      <a href={formatHash({ view: "home" })} className={styles.marca} aria-label="Fields', ir para a home">
        <Logo size={22} />
      </a>

      <nav aria-label="Vistas" className={styles.grupo}>
        {VISTAS.map(({ view, icone, label }, i) => (
          <a
            key={view}
            href={formatHash({ view })}
            className={styles.item}
            title={`${label} (${i + 1})`}
            aria-current={vistaAtiva(rota, view) ? "page" : undefined}
          >
            <Icon name={icone} size={20} />
            <span>{label}</span>
          </a>
        ))}
      </nav>

      <div className={`${styles.grupo} ${styles.base}`}>
        <button type="button" className={styles.item} title={`Buscar (${rotuloDoAtalho()})`} onClick={onBuscar}>
          <Icon name="search" size={20} />
          <span>Buscar</span>
        </button>
        <div className={styles.miudos}>
          <button type="button" className={styles.miudo} aria-label="Atalhos do teclado" title="Atalhos do teclado (?)" onClick={onAtalhos}>
            <Icon name="keyboard" />
          </button>
          <ThemeToggle className={styles.miudo} />
          <button type="button" className={styles.miudo} aria-label="Sair" title="Sair" disabled={saindo} onClick={sair}>
            <Icon name="log-out" />
          </button>
        </div>
      </div>
    </div>
  );
}

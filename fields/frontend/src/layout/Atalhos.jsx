import { listaDeAtalhos } from "../lib/atalhos.js";
import { Dialogo, Icon, IconButton, Tecla } from "../ui/index.js";
import styles from "./Atalhos.module.css";

/** A ajuda do teclado ("?"). A lista sai de lib/atalhos.js, ao lado de quem lê as teclas. */
export function Atalhos({ onClose }) {
  return (
    <Dialogo label="Atalhos do teclado" onClose={onClose}>
      <header className={styles.topo}>
        <h2 className={styles.titulo}>Atalhos</h2>
        <IconButton autoFocus aria-label="Fechar" onClick={onClose}>
          <Icon name="x" />
        </IconButton>
      </header>
      <div className={styles.grupos}>
        {listaDeAtalhos().map(({ grupo, itens }) => (
          <section key={grupo} aria-label={grupo}>
            <h3 className={styles.grupo}>{grupo}</h3>
            <dl>
              {itens.map(({ teclas, rotulo }) => (
                <div key={rotulo} className={styles.linha}>
                  <dt>{rotulo}</dt>
                  <dd className={styles.teclas}>
                    {teclas.map((t) => (
                      <Tecla key={t}>{t}</Tecla>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialogo>
  );
}

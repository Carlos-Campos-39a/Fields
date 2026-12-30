import { ThemeToggle } from "../layout/ThemeToggle.jsx";
import { Icon } from "../ui/index.js";
import { Catalogo } from "./Catalogo.jsx";
import { Cupons } from "./Cupons.jsx";
import { Dicas } from "./Dicas.jsx";
import { Pessoas } from "./Pessoas.jsx";
import { VisaoGeral } from "./VisaoGeral.jsx";
import { linkPat, usePatMarca } from "./usePat.js";
import styles from "./Pat.module.css";

const SECOES = [
  { chave: "", rotulo: "Visão geral", Tela: VisaoGeral },
  { chave: "catalogo", rotulo: "Catálogo", Tela: Catalogo },
  { chave: "pessoas", rotulo: "Pessoas", Tela: Pessoas },
  { chave: "cupons", rotulo: "Cupons", Tela: Cupons },
  { chave: "dicas", rotulo: "Dicas", Tela: Dicas },
];

/** A casca da Pat: outro produto, com marca e navegação próprias, dentro da sessão do Fields'. */
export function PatShell({ rota, navegar }) {
  usePatMarca("Pat · Restaurantes e festas");
  const [secao = "", id = null] = (rota.id ?? "").split("/");
  const atual = SECOES.find((s) => s.chave === secao) ?? SECOES[0];

  return (
    <div className={styles.pat}>
      <header className={styles.topo}>
        <a className={styles.marca} href={linkPat("")} aria-label="Pat, início">pat</a>
        <nav aria-label="Seções da Pat" className={styles.abas}>
          {SECOES.map((s) => (
            <a key={s.chave} href={linkPat(s.chave)} aria-current={s === atual ? "page" : undefined}>{s.rotulo}</a>
          ))}
        </nav>
        <div className={styles.topoFim}>
          <ThemeToggle className={styles.tema} />
          <a className={styles.voltar} href="#/" aria-label="Voltar ao Fields'"><Icon name="chevron-left" size={14} /><span>Fields'</span></a>
        </div>
      </header>
      <div className={styles.palco}>
        <atual.Tela id={id} irPara={(s, i, opcoes) => navegar({ view: "pat", id: i ? `${s}/${i}` : s }, opcoes)} />
      </div>
    </div>
  );
}

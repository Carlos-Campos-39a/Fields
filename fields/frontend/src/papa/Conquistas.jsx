import { Secao } from "../pat/pecas.jsx";
import { Medalha } from "./Medalha.jsx";
import { MODALIDADES, dataDoRecorde, valorDoRecorde } from "./formato.js";
import { linkPapa } from "./usePapa.js";
import styles from "./Papa.module.css";

export function Conquistas({ p }) {
  const grupos = [...new Set(p.conquistas.map((c) => c.grupo))];
  const comRecorde = MODALIDADES.map((m) => ({ ...m, recordes: p.recordes.filter((r) => r.modalidade === m.codigo) })).filter((m) => m.recordes.length);
  const ganhas = p.conquistas.filter((c) => c.ganha).length;
  return (
    <>
      <section className={styles.cartaz}>
        <div className={styles.recordes}>
          <h1>Recordes pessoais</h1>
          {p.recordes.length === 0 ? <p>O primeiro treino com distância ou carga abre o quadro.</p> : (
            comRecorde.map((m) => (
              <section key={m.codigo}>
                {comRecorde.length > 1 && <h2>{m.rotulo}<a href={linkPapa("modalidades", m.slug)}>Ver a modalidade</a></h2>}
                <dl>
                  {m.recordes.slice(0, m.codigo === "CORRIDA" ? undefined : 3).map((r) => <div key={r.codigo}><dt>{r.rotulo}</dt><dd>{valorDoRecorde(r)}<small>{dataDoRecorde(r)}</small></dd></div>)}
                </dl>
              </section>
            ))
          )}
        </div>
      </section>
      <div className={`${styles.palco} ${styles.pilha}`}>
        <div className={styles.cabeca}><div><h1>Medalhas</h1><p>{ganhas} de {p.conquistas.length} no peito.</p></div></div>
        {grupos.map((g) => (
          <Secao key={g} titulo={g}>
            <ul className={styles.grade}>{p.conquistas.filter((c) => c.grupo === g).map((c) => <Medalha key={c.codigo} c={c} />)}</ul>
          </Secao>
        ))}
      </div>
    </>
  );
}

import { comKm, diaMes, km } from "./formato.js";
import styles from "./Semanas.module.css";

/** O teto do eixo: o primeiro número redondo acima do maior. */
function tetoDe(maior) {
  const passo = [5, 10, 20, 40, 60, 80, 100, 150, 200, 300].find((n) => n * 1000 >= maior);
  return passo ? passo * 1000 : maior;
}

const descricao = (s) => [
  `Semana de ${diaMes(s.inicio)}: ${comKm(s.distancia_m)}`,
  s.planejado_m ? `plano ${comKm(s.planejado_m)}` : null,
  s.planejadas ? `${s.cumpridas} de ${s.planejadas} sessões` : `${s.treinos} ${s.treinos === 1 ? "treino" : "treinos"}`,
].filter(Boolean).join(", ");

/** Km por semana: a coluna é o que correu; a sombra atrás dela, o que o plano pedia. */
export function Semanas({ semanas }) {
  const teto = tetoDe(Math.max(1, ...semanas.flatMap((s) => [s.distancia_m, s.planejado_m])));
  const comPlano = semanas.some((s) => s.planejado_m > 0);
  const maior = semanas.reduce((m, s) => (s.distancia_m > m.distancia_m ? s : m), semanas[0]);
  const alto = (m) => `${(m / teto) * 100}%`;
  return (
    <figure className={styles.grafico}>
      {comPlano && (
        <figcaption><span className={styles.chaveFeito} />Corrido<span className={styles.chavePlano} />Plano</figcaption>
      )}
      <div className={styles.area}>
        <div className={styles.eixo} aria-hidden="true"><span>{km(teto)} km</span><span>{km(teto / 2)}</span><span>0</span></div>
        <ol className={styles.colunas}>
          {semanas.map((s, i) => (
            <li key={s.inicio} tabIndex={0} aria-label={descricao(s)}>
              <div className={styles.coluna}>
                {s.planejado_m > 0 && <i className={styles.plano} style={{ height: alto(s.planejado_m) }} />}
                {s.distancia_m > 0 && <i className={styles.feito} style={{ height: alto(s.distancia_m) }} />}
                {(s === maior || i === semanas.length - 1) && s.distancia_m > 0 && (
                  <b style={{ bottom: alto(Math.max(s.distancia_m, s.planejado_m)) }}>{km(s.distancia_m)}</b>
                )}
              </div>
              <span className={styles.rotulo} aria-hidden="true">{diaMes(s.inicio)}</span>
              <span className={styles.dica} aria-hidden="true">{descricao(s)}</span>
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
}

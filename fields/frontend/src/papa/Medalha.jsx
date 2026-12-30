import { dataLonga, progresso } from "./formato.js";
import styles from "./Medalha.module.css";

const emKm = (c) => c.alvo / 1000;
const NUMERO = { DISTANCIA: emKm, TOTAL: emKm, BIKE: emKm, NADO: emKm };
const SIMBOLO = { PRIMEIRO_TREINO: "1º", SEMANA_PERFEITA: "7/7", MADRUGADOR: "5h", HYROX_INTEIRO: "8/8", PRIMEIRA_PROVA: "Nº", DE_VOLTA: "↺" };

/** A medalha de prova: fita e disco. Bloqueada, só o contorno, com o que falta. */
export function Medalha({ c, compacta = false }) {
  const marca = SIMBOLO[c.codigo] ?? NUMERO[c.codigo.split("_")[0]]?.(c) ?? c.alvo;
  return (
    <li className={`${styles.medalha} ${c.ganha ? styles.ganha : ""} ${compacta ? styles.compacta : ""}`}>
      <svg viewBox="0 0 80 96" aria-hidden="true">
        <path className={styles.fitaA} d="M16 0h20l12 36H30z" />
        <path className={styles.fitaB} d="M64 0H44L32 36h18z" />
        <circle className={styles.aro} cx="40" cy="62" r="32" />
        <circle className={styles.disco} cx="40" cy="62" r="26" />
        <text x="40" y="63" dominantBaseline="central" textAnchor="middle" fontSize={String(marca).length > 3 ? 19 : 25}>{marca}</text>
      </svg>
      <div>
        <h3>{c.nome}</h3>
        <p>{c.descricao}</p>
        {c.ganha ? (c.conquistada_em && <small>{dataLonga(c.conquistada_em)}</small>) : (
          <>
            <i style={{ "--parte": `${(c.atual / c.alvo) * 100}%` }} aria-hidden="true" />
            <small>{progresso(c)}</small>
          </>
        )}
      </div>
    </li>
  );
}

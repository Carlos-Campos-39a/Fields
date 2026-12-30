import { useId } from "react";
import { contornoIluminado, faseDaLua, nomeDaFase } from "../lib/lua.js";
import styles from "./Lua.module.css";

const R = 34;
const CRATERAS = [[-13, -11, 6], [9, -18, 3.5], [14, 4, 7], [-6, 13, 4.5], [-20, 7, 3], [4, 24, 3]];

/** A Lua como ela está hoje, vista do Brasil. */
export function Lua({ agora }) {
  const fase = faseDaLua(agora);
  const nome = nomeDaFase(fase);
  const recorte = useId();
  return (
    <svg className={styles.lua} viewBox="-36 -36 72 72" role="img" aria-label={`${nome} hoje`}>
      <title>{nome}</title>
      <clipPath id={recorte}>
        <path d={contornoIluminado(fase, R)} />
      </clipPath>
      <circle r={R} className={styles.sombra} />
      <g clipPath={`url(#${recorte})`}>
        <circle r={R} className={styles.luz} />
        {CRATERAS.map(([x, y, r]) => (
          <circle key={`${x},${y}`} cx={x} cy={y} r={r} className={styles.cratera} />
        ))}
      </g>
    </svg>
  );
}

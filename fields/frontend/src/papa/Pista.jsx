import { comKm, km } from "./formato.js";
import styles from "./Pista.module.css";

// A volta na pista: a semana como um oval de atletismo. Na raia de fora, os km de corrida; na de
// dentro, os treinos de qualquer modalidade contra o alvo da semana.

const RAIAS = [0, 1, 2, 3];
const LARGURA = 17;
const oval = (r) => { // r = distância da borda até o eixo da raia
  const [l, a] = [560 - 2 * r, 300 - 2 * r];
  return { x: r, y: r, width: l, height: a, rx: a / 2 };
};

function Volta({ raia, parte, classe }) {
  const p = Math.min(Math.max(parte, 0), 1) * 100;
  if (p === 0) return null;
  // pathLength 100: o traço é a porcentagem. O espelho faz correr no sentido da pista, o anti-horário.
  return <rect {...oval(18 + raia * LARGURA)} className={classe} pathLength={100} strokeDasharray={p >= 100 ? undefined : `${p} 100`} />;
}

export function Pista({ semana: s }) {
  const texto = `${comKm(s.distancia_m)}${s.planejado_m ? ` de ${comKm(s.planejado_m)}` : ""} nesta semana, ${s.treinos} de ${s.alvo} treinos`;
  return (
    <div className={styles.pista}>
      <svg viewBox="0 0 560 300" role="img" aria-label={texto}>
        <rect x="1" y="1" width="558" height="298" rx="149" className={styles.piso} />
        <g transform="translate(560 0) scale(-1 1)">
          {s.planejado_m > 0 && <Volta raia={0.5} parte={s.distancia_m / s.planejado_m} classe={styles.corrida} />}
          <Volta raia={2} parte={s.treinos / s.alvo} classe={styles.treinos} />
        </g>
        {RAIAS.map((i) => <rect key={i} {...oval(9.5 + i * LARGURA)} className={styles.raia} />)}
        <rect {...oval(9.5 + 4 * LARGURA)} className={styles.gramado} />
        <path d="M411 1v77" className={styles.largada} />
      </svg>
      <div className={styles.placar} aria-hidden="true">
        <strong>{km(s.distancia_m)}</strong>
        <span>{s.planejado_m ? `de ${comKm(s.planejado_m)}` : "km de corrida"}</span>
        <small>{s.treinos} de {s.alvo} treinos</small>
      </div>
    </div>
  );
}

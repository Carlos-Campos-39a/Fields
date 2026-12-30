import styles from "./Ceu.module.css";

// Sorteio com semente fixa: o mesmo céu em toda visita, sem pular a cada render.
function sortear(semente) {
  let s = semente;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

const ESTRELAS = (() => {
  const r = sortear(39);
  return Array.from({ length: 110 }, (_, i) => ({
    x: Math.round(r() * 1600),
    y: Math.round(r() * 1000),
    r: 0.5 + r() ** 3 * 1.1,
    o: 0.25 + r() * 0.55,
    pisca: i % 14 === 0 ? `${(r() * 6).toFixed(1)}s` : null,
  }));
})();

/**
 * O céu estrelado do fundo: decorativo, atrás de tudo e sem clique. O pai precisa de
 * `position: relative; isolation: isolate`. Some no centro (máscara no CSS), onde fica o texto.
 */
export function Ceu() {
  return (
    <svg className={styles.ceu} viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {ESTRELAS.map((e) => (
        <circle
          key={`${e.x},${e.y}`}
          cx={e.x}
          cy={e.y}
          r={e.r}
          opacity={e.o}
          className={e.pisca ? styles.pisca : undefined}
          style={e.pisca ? { animationDelay: e.pisca } : undefined}
        />
      ))}
    </svg>
  );
}

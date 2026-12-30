import { comKm, contar, diaMes, metros } from "./formato.js";
import styles from "./Semanas.module.css";

const KM = [1, 2, 4, 5, 10, 20, 40, 60, 80, 100, 150, 200, 300, 400, 600, 1000].map((n) => n * 1000);
/** O que a coluna mede: de onde vem, como se escreve e as alturas redondas do eixo. */
const DISTANCIA = { feito: (m) => m.distancia_m, plano: (m) => m.planejado_m, escrever: comKm, tetos: KM };
const TREINOS = { feito: (m) => m.treinos, plano: () => 0, escrever: contar, curto: String, tetos: [4, 8, 12, 16, 20, 30, 40] };
const MEDIDA = { CORRIDA: DISTANCIA, BIKE: DISTANCIA, NATACAO: { ...DISTANCIA, escrever: metros }, FORCA: TREINOS, HYROX: TREINOS, OUTRO: TREINOS };
export const mostraDistancia = (modalidade) => MEDIDA[modalidade] !== TREINOS;
const NADA = { treinos: 0, distancia_m: 0, planejado_m: 0 };

/** Uma modalidade por semana: a coluna é o que fez; a sombra atrás dela, o que o plano pedia. */
export function Semanas({ semanas, modalidade = "CORRIDA" }) {
  const { feito, plano, escrever, curto = (v) => escrever(v).replace(/ k?m$/, ""), tetos } = MEDIDA[modalidade];
  const barras = semanas.map((s) => {
    const m = s.por_modalidade[modalidade] ?? NADA;
    return { inicio: s.inicio, feito: feito(m), plano: plano(m), texto: [`Semana de ${diaMes(s.inicio)}: ${escrever(feito(m))}`,
      plano(m) ? `plano ${escrever(plano(m))}` : null, feito(m) && feito !== TREINOS.feito ? contar(m.treinos) : null].filter(Boolean).join(", ") };
  });
  const topo = Math.max(1, ...barras.flatMap((b) => [b.feito, b.plano]));
  const teto = tetos.find((n) => n >= topo) ?? topo;
  const maior = barras.reduce((m, b) => (b.feito > m.feito ? b : m), barras[0]);
  const alto = (v) => `${(v / teto) * 100}%`;
  return (
    <figure className={styles.grafico}>
      {barras.some((b) => b.plano > 0) && (
        <figcaption><span className={styles.chaveFeito} />Feito<span className={styles.chavePlano} />Plano</figcaption>
      )}
      <div className={styles.area}>
        <div className={styles.eixo} aria-hidden="true"><span>{escrever(teto)}</span><span>{curto(teto / 2)}</span><span>0</span></div>
        <ol className={styles.colunas}>
          {barras.map((b, i) => (
            <li key={b.inicio} tabIndex={0} aria-label={b.texto}>
              <div className={styles.coluna}>
                {b.plano > 0 && <i className={styles.plano} style={{ height: alto(b.plano) }} />}
                {b.feito > 0 && <i className={styles.feito} style={{ height: alto(b.feito) }} />}
                {(b === maior || i === barras.length - 1) && b.feito > 0 && (
                  <b style={{ bottom: alto(Math.max(b.feito, b.plano)) }}>{curto(b.feito)}</b>
                )}
              </div>
              <span className={styles.rotulo} aria-hidden="true">{diaMes(b.inicio)}</span>
              <span className={styles.dica} aria-hidden="true">{b.texto}</span>
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
}

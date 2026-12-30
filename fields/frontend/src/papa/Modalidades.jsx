import { useEffect, useRef, useState } from "react";
import { Secao } from "../pat/pecas.jsx";
import { Button, EmptyState, Icon } from "../ui/index.js";
import { FormTreino } from "./FormTreino.jsx";
import { Semanas, mostraDistancia } from "./Semanas.jsx";
import { LinhaDeTreino } from "./Treinos.jsx";
import {
  ESTACOES, MODALIDADES, contar, dataCurta, dataDoRecorde, diaMes, distancia, exerciciosEmTexto, intensidade, modalidadeDe, quilos, tempo, valorDoRecorde,
} from "./formato.js";
import { linkPapa } from "./usePapa.js";
import styles from "./Papa.module.css";
import proprio from "./Modalidades.module.css";

const PARTIDA = {
  CORRIDA: "Conte uma corrida no WhatsApp ou registre aqui.",
  FORCA: "Conte no WhatsApp: “supino 3x10 com 60 kg”. A carga de cada exercício vira um gráfico.",
  BIKE: "Conte no WhatsApp: “pedalei 40 km em uma hora e meia”.",
  NATACAO: "Conte no WhatsApp: “nadei 1.500 metros em 30 minutos”.",
  HYROX: "Conte as estações e os tempos no WhatsApp: “ski em 4:30, sled push em 3 minutos”.",
  OUTRO: "Yoga, pilates, caminhada, futebol: conte quanto tempo durou.",
};

/** Uma visão por modalidade: os números dela, a semana a semana, e o que só ela tem. */
export function Modalidades({ p, id, sub, recarregar }) {
  const [form, setForm] = useState(null);
  const m = MODALIDADES.find((x) => x.slug === sub) ?? MODALIDADES.find((x) => p.modalidades.some((t) => t.codigo === x.codigo && t.treinos)) ?? MODALIDADES[0];
  const troca = useRef(null);
  // No celular a fila rola: a modalidade aberta fica à vista, sem mexer na rolagem da página.
  useEffect(() => {
    const [fila, atual] = [troca.current, troca.current?.querySelector("[aria-current]")];
    if (atual) fila.scrollLeft = atual.offsetLeft - fila.offsetLeft - (fila.clientWidth - atual.offsetWidth) / 2;
  }, [m]);
  const t = p.modalidades.find((x) => x.codigo === m.codigo);
  const treinos = p.treinos.filter((x) => modalidadeDe(x) === m.codigo).reverse();
  const recordes = p.recordes.filter((r) => r.modalidade === m.codigo && r.unidade !== "kg" && !r.codigo.startsWith("ESTACAO_"));
  const numeros = [
    ["Treinos", String(t.treinos)],
    t.distancia_m > 0 && [m.codigo === "HYROX" ? "Corrido entre as estações" : "Distância", distancia(m.codigo, t.distancia_m)],
    t.duracao_s > 0 && ["Tempo", tempo(t.duracao_s)],
    intensidade(m.codigo, t.ritmo_medio_s) && [m.codigo === "BIKE" ? "Velocidade média" : "Ritmo médio", intensidade(m.codigo, t.ritmo_medio_s)],
    t.volume_kg > 0 && ["Peso movido", quilos(t.volume_kg)],
  ].filter(Boolean);

  return (
    <>
      <section className={styles.cartaz}>
        <div className={styles.recordes}>
          <nav ref={troca} className={proprio.troca} aria-label="Modalidades">
            {MODALIDADES.map((x) => (
              <a key={x.slug} href={linkPapa("modalidades", x.slug)} aria-current={x === m ? "page" : undefined}><Icon name={x.icone} size={16} />{x.rotulo}</a>
            ))}
          </nav>
          <div className={proprio.titulo}>
            <h1>{m.rotulo}</h1>
            <button type="button" className={styles.largar} onClick={() => setForm({ tipo: m.tipo })}><Icon name="plus" />Registrar treino</button>
          </div>
          {t.treinos > 0 && <dl>{numeros.map(([r, v]) => <div key={r}><dt>{r}</dt><dd>{v}</dd></div>)}</dl>}
        </div>
      </section>

      <div className={styles.palco}>
        {t.treinos === 0 ? <EmptyState icon={m.icone} title="Nada por aqui ainda" description={PARTIDA[m.codigo]} /> : (
          <>
            {m.codigo === "FORCA" && p.exercicios.length > 0 && <Cargas exercicios={p.exercicios} />}
            {m.codigo === "HYROX" && <Estacoes p={p} />}
            <div className={recordes.length ? styles.duas : proprio.uma}>
              <Secao titulo={mostraDistancia(m.codigo) ? "Distância por semana" : "Treinos por semana"}><Semanas semanas={p.semanas} modalidade={m.codigo} /></Secao>
              {recordes.length > 0 && (
                <Secao titulo="Recordes">
                  <dl className={proprio.lista}>
                    {recordes.map((r) => <div key={r.codigo}><dt>{r.rotulo}<small>{dataDoRecorde(r)}</small></dt><dd>{valorDoRecorde(r)}</dd></div>)}
                  </dl>
                </Secao>
              )}
            </div>
            <div className={proprio.bloco}>
              <Secao titulo="Últimos treinos" acao={treinos.length > 8 && <a className={styles.verTudo} href={linkPapa("treinos")}>Ver todos</a>}>
                <ul className={styles.treinos}>{treinos.slice(0, 8).map((x) => <LinhaDeTreino key={x.id} t={x} p={p} aoAbrir={() => setForm(x)} />)}</ul>
              </Secao>
            </div>
          </>
        )}
      </div>
      {form && <FormTreino p={p} id={id} treino={form} aoFechar={() => setForm(null)} aoSalvar={recarregar} />}
    </>
  );
}

const CURTA = 8;

function Cargas({ exercicios }) {
  const [tudo, setTudo] = useState(false);
  return (
    <div className={proprio.bloco}>
      <Secao titulo="Evolução das cargas" acao={exercicios.length > CURTA && <Button size="sm" onClick={() => setTudo(!tudo)}>{tudo ? "Mostrar menos" : `Ver os ${exercicios.length}`}</Button>}>
        <ul className={proprio.cargas}>
          {exercicios.slice(0, tudo ? undefined : CURTA).map((e) => (
            <li key={e.chave}>
              <div><b>{e.nome}</b><small>{dataCurta(e.ultima_data)}: {exerciciosEmTexto(e.ultima.map((x) => ({ ...x, nome: "" }))).trim()}</small></div>
              <Linha pontos={e.pontos} />
              <div className={proprio.carga}>
                {e.melhor ? <><strong>{quilos(e.melhor.carga_kg)}</strong><small>maior carga, {diaMes(e.melhor.data)}</small></> : <small>sem carga, {contar(e.treinos)}</small>}
              </div>
            </li>
          ))}
        </ul>
      </Secao>
    </div>
  );
}

/** A maior carga de cada treino, na ordem. Com um ponto só ainda não há evolução para desenhar. */
function Linha({ pontos }) {
  const vistos = pontos.slice(-12);
  if (vistos.length < 2) return <span className={proprio.semLinha}>{vistos.length ? "Falta mais um treino" : ""}</span>;
  const cargas = vistos.map((x) => x.carga_kg);
  const [min, max] = [Math.min(...cargas), Math.max(...cargas)];
  const xy = vistos.map((x, i) => [6 + (i / (vistos.length - 1)) * 188, max === min ? 20 : 34 - ((x.carga_kg - min) / (max - min)) * 28]);
  return (
    <svg viewBox="0 0 200 40" className={proprio.linha} role="img" aria-label={`De ${quilos(cargas[0])} em ${diaMes(vistos[0].data)} a ${quilos(cargas.at(-1))} em ${diaMes(vistos.at(-1).data)}`}>
      <polyline points={xy.map((q) => q.join(",")).join(" ")} />
      {xy.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i === xy.length - 1 ? 4.5 : 3}><title>{`${dataCurta(vistos[i].data)}: ${quilos(cargas[i])}`}</title></circle>)}
    </svg>
  );
}

/** As oito, na ordem da prova. A barra é o melhor tempo: a mais comprida é onde se perde mais. */
function Estacoes({ p }) {
  const melhor = Object.fromEntries(p.recordes.filter((r) => r.codigo.startsWith("ESTACAO_")).map((r) => [r.codigo.slice(8), r]));
  const pior = Math.max(1, ...Object.values(melhor).map((r) => r.valor));
  return (
    <div className={proprio.bloco}>
      <Secao titulo="As oito estações">
        <ol className={proprio.estacoes}>
          {ESTACOES.map(([codigo, nome, medida], i) => {
            const e = p.estacoes.find((x) => x.codigo === codigo);
            const r = melhor[codigo];
            return (
              <li key={codigo}>
                <span className={proprio.numero}>{i + 1}</span>
                <div><b>{nome}</b><small>{medida}</small></div>
                <i style={{ "--parte": `${r ? (r.valor / pior) * 100 : 0}%` }} aria-hidden="true" />
                <div className={proprio.carga}>
                  {r ? <><strong>{tempo(r.valor)}</strong><small>{e.ultima_data !== r.data ? `última ${tempo(e.ultima_s)}, ${diaMes(e.ultima_data)}` : `melhor, ${diaMes(r.data)}`}</small></>
                    : <small>{e.vezes ? `feita ${e.vezes}x, sem tempo na medida oficial` : "ainda não treinada"}</small>}
                </div>
              </li>
            );
          })}
        </ol>
      </Secao>
    </div>
  );
}

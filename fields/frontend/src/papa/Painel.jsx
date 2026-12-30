import { useState } from "react";
import { api } from "../api.js";
import { useFalha } from "../lib/useFalha.js";
import { Formulario } from "../pat/Formulario.jsx";
import { Secao } from "../pat/pecas.jsx";
import { Button, Icon, useToast } from "../ui/index.js";
import { FormTreino } from "./FormTreino.jsx";
import { Medalha } from "./Medalha.jsx";
import { Pista } from "./Pista.jsx";
import { Semanas } from "./Semanas.jsx";
import { LinhaDeTreino } from "./Treinos.jsx";
import { MODALIDADES, TIPO, alvo, comKm, dataCurta, detalhe, diasEntre, quando, resumoDaModalidade } from "./formato.js";
import { linkPapa } from "./usePapa.js";
import styles from "./Papa.module.css";

const semanas = (n) => `${n} ${n === 1 ? "semana" : "semanas"}`;

const CAMPOS_META = [
  { nome: "objetivo", rotulo: "Objetivo", largo: true, ajuda: "O Papa-léguas leva isto em conta ao comentar." },
  { nome: "meta_treinos_semana", rotulo: "Treinos por semana", tipo: "numero", ajuda: "De qualquer modalidade. Vale nas semanas sem plano." },
];
const CAMPOS_DOR = [
  { nome: "parte", rotulo: "Onde dói", obrigatorio: true },
  { nome: "intensidade", rotulo: "Intensidade, de 1 a 10", tipo: "numero" },
  { nome: "desde", rotulo: "Desde", tipo: "data" },
  { nome: "nota", rotulo: "Observação", tipo: "area", largo: true },
];

/** O que o cartaz diz da sequência. Cobra sem culpar. */
function recado({ sequencia: s, semana }) {
  if (s.atual === 0) return "Cumpra esta semana e a sequência começa.";
  if (semana.cumprida) return s.atual === s.melhor && s.melhor > 1 ? "É a sua melhor sequência." : "Esta semana já está garantida.";
  return "Falta fechar esta semana para ela crescer.";
}

export function Painel({ p, id, recarregar }) {
  const toast = useToast();
  const falha = useFalha();
  const [form, setForm] = useState(null);
  const proxima = p.sessoes.find((s) => !s.treino && s.data >= p.hoje);
  const abertas = p.dores.filter((d) => !d.resolvida_em);
  const ganhas = p.conquistas.filter((c) => c.ganha).sort((a, b) => ((a.conquistada_em ?? "") < (b.conquistada_em ?? "") ? 1 : -1)).slice(0, 3);
  const quase = p.conquistas.filter((c) => !c.ganha).sort((a, b) => b.atual / b.alvo - a.atual / a.alvo).slice(0, ganhas.length ? 1 : 3);
  const gastos = p.tenis.filter((t) => !t.aposentado && t.uso >= 0.9);
  const faltam = p.plano?.prova_data ? diasEntre(p.hoje, p.plano.prova_data) : -1;
  const praticadas = MODALIDADES.filter((m) => p.modalidades.some((x) => x.codigo === m.codigo && x.treinos));
  const fechar = () => setForm(null);

  async function passou(d) {
    try { await api.papa.editar(id, "dores", d.id, { resolvida: true }); recarregar(); toast.show({ message: "Boa! Dor encerrada.", tone: "success" }); }
    catch (e) { falha("PAPA_DOR_FALHOU", "Não foi possível encerrar a dor.", e); }
  }

  return (
    <>
      <section className={styles.cartaz}>
        <div className={styles.cartazDentro}>
          <Pista semana={p.semana} />
          <div className={styles.sequencia}>
            <h1><Icon name="flame" size={44} />{p.sequencia.atual > 0 ? `${semanas(p.sequencia.atual)} em sequência` : "Sequência na largada"}</h1>
            <p>{recado(p)}</p>
            <div className={styles.proxima}>
              {proxima ? (
                <>
                  <span>Próximo treino, {quando(proxima.data, p.hoje)}</span>
                  <strong>{TIPO[proxima.tipo]} {alvo(proxima)}</strong>
                  {detalhe(proxima) && <p>{proxima.descricao}</p>}
                </>
              ) : (
                <>
                  <span>Sem treino pela frente</span>
                  <a href={linkPapa("plano")}>{p.plano ? "Ver o plano" : "Colocar o seu plano"}</a>
                </>
              )}
            </div>
            <div className={styles.acoes}>
              <button type="button" className={styles.largar} onClick={() => setForm("treino")}><Icon name="plus" />Registrar treino</button>
              <button type="button" className={styles.discreto} onClick={() => setForm("meta")}>Objetivo e meta</button>
            </div>
          </div>
        </div>
      </section>

      <div className={styles.palco}>
        {(p.corredor.perfil.objetivo || faltam >= 0) && (
          <p className={styles.objetivo}>
            <Icon name="flag" size={18} />
            {[p.corredor.perfil.objetivo ?? p.plano?.nome, faltam > 0 && `${faltam} ${faltam === 1 ? "dia" : "dias"} para a prova`, faltam === 0 && "A prova é hoje"].filter(Boolean).join(" · ")}
          </p>
        )}
        {praticadas.some((m) => m.codigo !== "CORRIDA") && (
          <ul className={styles.modalidades} aria-label="Esta semana, por modalidade">
            {praticadas.map((m) => {
              const s = p.semana.por_modalidade[m.codigo];
              return (
                <li key={m.codigo}><a href={linkPapa("modalidades", m.slug)}>
                  <Icon name={m.icone} size={20} /><b>{m.rotulo}</b><small>{s?.treinos ? resumoDaModalidade(m.codigo, s) : "Nada nesta semana"}</small>
                </a></li>
              );
            })}
          </ul>
        )}
        <div className={styles.duas}>
          <Secao titulo="Km de corrida por semana">
            {p.treinos.length || p.sessoes.length ? <Semanas semanas={p.semanas} /> : <p className={styles.vazioLinha}>O gráfico começa no primeiro treino.</p>}
          </Secao>
          <Secao titulo="Medalhas" acao={<a className={styles.verTudo} href={linkPapa("conquistas")}>Ver todas</a>}>
            <ul className={styles.medalhasCurtas}>{[...ganhas, ...quase].map((c) => <Medalha key={c.codigo} c={c} compacta />)}</ul>
          </Secao>
        </div>
        <div className={styles.duas}>
          <Secao titulo="Últimos treinos" acao={<a className={styles.verTudo} href={linkPapa("treinos")}>Ver todos</a>}>
            {p.treinos.length === 0 ? <p className={styles.vazioLinha}>Conte um treino no WhatsApp ou registre aqui.</p>
              : <ul className={styles.treinos}>{p.treinos.slice(-4).reverse().map((t) => <LinhaDeTreino key={t.id} t={t} p={p} aoAbrir={() => setForm(t)} />)}</ul>}
          </Secao>
          <Secao titulo="Corpo e tênis" acao={<Button size="sm" onClick={() => setForm("dor")}>Anotar dor</Button>}>
            <ul className={styles.cuidados}>
              {abertas.map((d) => (
                <li key={d.id}>
                  <Icon name="alert" size={18} />
                  <span><b>{d.parte}</b>{d.intensidade ? `, ${d.intensidade} de 10` : ""}<small>desde {dataCurta(d.desde)}</small></span>
                  <Button size="sm" onClick={() => passou(d)}>Passou</Button>
                </li>
              ))}
              {gastos.map((t) => (
                <li key={t.id}>
                  <Icon name="footprints" size={18} />
                  <span><b>{t.nome}</b><small>{comKm(t.km * 1000)} de {comKm(t.limite_km * 1000)}: {t.uso >= 1 ? "passou do limite" : "perto do limite"}</small></span>
                </li>
              ))}
              {!abertas.length && !gastos.length && <li className={styles.vazioLinha}>Nenhuma dor aberta e nenhum tênis no limite.</li>}
            </ul>
          </Secao>
        </div>
      </div>

      {form === "treino" && <FormTreino p={p} id={id} aoFechar={fechar} aoSalvar={recarregar} />}
      {form?.id && <FormTreino p={p} id={id} treino={form} aoFechar={fechar} aoSalvar={recarregar} />}
      {form === "meta" && (
        <Formulario titulo="Objetivo e meta" campos={CAMPOS_META} inicial={p.corredor.perfil} aoFechar={fechar}
          aoSalvar={async (v) => { await api.papa.salvarPerfil(id, v); fechar(); recarregar(); }} />
      )}
      {form === "dor" && (
        <Formulario titulo="Anotar dor" campos={CAMPOS_DOR} inicial={{ desde: p.hoje }} aoFechar={fechar}
          aoSalvar={async (v) => { await api.papa.criar(id, "dores", v); fechar(); recarregar(); }} />
      )}
    </>
  );
}

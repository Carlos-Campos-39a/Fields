import { useState } from "react";
import { api } from "../api.js";
import { useFalha } from "../lib/useFalha.js";
import { Button, EmptyState, Icon, IconButton, useToast } from "../ui/index.js";
import { FormTreino } from "./FormTreino.jsx";
import { MODALIDADES, TIPO, comKm, contar, diaMes, diaSemana, distancia, medidasDoTreino, mesAno, modalidadeDe, nomeDoTreino } from "./formato.js";
import styles from "./Papa.module.css";

/** Um treino em linha: o dia, o tipo com o que se disse dele, e as medidas. Clicar abre a edição. */
export function LinhaDeTreino({ t, p, aoAbrir, aoExcluir }) {
  const sessao = t.sessao_id && p.sessoes.find((s) => s.id === t.sessao_id);
  const [medida, resto] = medidasDoTreino(t);
  const nota = [sessao?.status === "PARCIAL" && "Plano feito em parte", sessao?.status === "FEITA" && "Plano cumprido", t.esforco && `esforço ${t.esforco}`, t.sensacao].filter(Boolean).join(" · ");
  return (
    <li>
      <button type="button" onClick={aoAbrir}>
        <time dateTime={t.data}><b>{diaMes(t.data)}</b>{diaSemana(t.data)}</time>
        <span className={styles.treinoNome}><b>{nomeDoTreino(t)}</b>{nota && <small>{nota}</small>}</span>
        <span className={styles.treinoMedida}><b>{medida}</b><small>{resto}</small></span>
      </button>
      {aoExcluir && <IconButton size="sm" tone="danger" aria-label={`Excluir o treino de ${diaMes(t.data)}`} onClick={aoExcluir}><Icon name="trash" /></IconButton>}
    </li>
  );
}

export function Treinos({ p, id, recarregar }) {
  const toast = useToast();
  const falha = useFalha();
  const [modalidade, setModalidade] = useState("");
  const [tipo, setTipo] = useState("");
  const [form, setForm] = useState(null);
  const feitas = MODALIDADES.filter((m) => p.modalidades.some((x) => x.codigo === m.codigo && x.treinos));
  const escolher = (m) => { setModalidade(m); setTipo(""); };
  const tipos = modalidade === "CORRIDA" || feitas.length === 1 ? [...new Set(p.treinos.map((t) => t.tipo).filter((t) => modalidadeDe({ tipo: t }) === "CORRIDA"))] : [];
  const lista = p.treinos.filter((t) => (!modalidade || modalidadeDe(t) === modalidade) && (!tipo || t.tipo === tipo)).reverse();
  const doMes = modalidade || "CORRIDA"; // sem filtro, o mês soma a corrida: km de bike não se junta a km de corrida
  const somaDoMes = (treinos) => {
    const m = treinos.filter((t) => modalidadeDe(t) === doMes).reduce((s, t) => s + (t.distancia_m ?? 0), 0);
    return [contar(treinos.length), m > 0 && `${distancia(doMes, m)}${modalidade || feitas.length === 1 ? "" : " de corrida"}`].filter(Boolean).join(", ");
  };
  const meses = porMes(lista);

  async function excluir(t) {
    if (!window.confirm(`Excluir o treino de ${diaMes(t.data)}?`)) return;
    try { await api.papa.excluir(id, "treinos", t.id); recarregar(); toast.show({ message: "Treino excluído." }); }
    catch (e) { falha("PAPA_EXCLUIR_FALHOU", "Não foi possível excluir o treino.", e); }
  }

  return (
    <div className={`${styles.palco} ${styles.pilha}`}>
      <div className={styles.cabeca}>
        <div><h1>Treinos</h1><p>{contar(p.totais.treinos)}{p.totais.distancia_m ? `, ${comKm(p.totais.distancia_m)} de corrida` : ""}.</p></div>
        <Button variant="primary" icon={<Icon name="plus" />} onClick={() => setForm({})}>Registrar treino</Button>
      </div>
      {feitas.length > 1 && (
        <div className={styles.filtros}>
          <Button size="sm" aria-pressed={!modalidade} onClick={() => escolher("")}>Todos</Button>
          {feitas.map((m) => <Button key={m.codigo} size="sm" icon={<Icon name={m.icone} />} aria-pressed={modalidade === m.codigo} onClick={() => escolher(m.codigo)}>{m.rotulo}</Button>)}
        </div>
      )}
      {tipos.length > 1 && (
        <div className={styles.filtros}>
          {["", ...tipos].map((t) => <Button key={t} size="sm" aria-pressed={tipo === t} onClick={() => setTipo(t)}>{t ? TIPO[t] : feitas.length > 1 ? "Toda corrida" : "Todos"}</Button>)}
        </div>
      )}
      {lista.length === 0 && <EmptyState icon="footprints" title="Nenhum treino ainda" description="Conte no WhatsApp, por texto ou áudio, ou registre aqui." />}
      {[...meses].map(([mes, treinos]) => (
        <section key={mes} className={styles.mes}>
          <h2><b>{mesAno(`${mes}-01`)}</b><span>{somaDoMes(treinos)}</span></h2>
          <ul className={styles.treinos}>{treinos.map((t) => <LinhaDeTreino key={t.id} t={t} p={p} aoAbrir={() => setForm(t)} aoExcluir={() => excluir(t)} />)}</ul>
        </section>
      ))}
      {form && <FormTreino p={p} id={id} treino={form} aoFechar={() => setForm(null)} aoSalvar={recarregar} />}
    </div>
  );
}

function porMes(lista) {
  const meses = new Map();
  for (const t of lista) meses.set(t.data.slice(0, 7), [...(meses.get(t.data.slice(0, 7)) ?? []), t]);
  return meses;
}

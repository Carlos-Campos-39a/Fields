import { useState } from "react";
import { api } from "../api.js";
import { useFalha } from "../lib/useFalha.js";
import { Formulario } from "../pat/Formulario.jsx";
import { Button, EmptyState, Icon, IconButton } from "../ui/index.js";
import { ColarPlano } from "./ColarPlano.jsx";
import { FormTreino } from "./FormTreino.jsx";
import { STATUS, TIPO, TIPOS, alvo, comKm, dataLonga, detalhe, diaMes, diaSemana, medidasDoTreino, modalidadeDe, mudancas, nomeDoTreino, ritmoDoTreino, segundaDe, semMetros, sessaoParaForm, somarDias } from "./formato.js";
import styles from "./Papa.module.css";

const CAMPOS = [
  { nome: "data", rotulo: "Dia", tipo: "data", obrigatorio: true },
  { nome: "tipo", rotulo: "Tipo", tipo: "escolha", obrigatorio: true, opcoes: TIPOS },
  { nome: "distancia_km", rotulo: "Distância (km)", tipo: "numero", se: (v) => !["NATACAO", "FORCA"].includes(v.tipo) },
  { nome: "distancia_metros", rotulo: "Distância (m)", tipo: "numero", se: (v) => v.tipo === "NATACAO" },
  { nome: "duracao", rotulo: "Tempo", ajuda: "40:00 ou 1:30:00" },
  { nome: "ritmo", rotulo: "Ritmo alvo", ajuda: "5:30 por km; na natação, 1:50 por 100 m", se: (v) => v.tipo === "NATACAO" || modalidadeDe(v) === "CORRIDA" },
  { nome: "descricao", rotulo: "O treino", tipo: "area", largo: true, ajuda: "Séries, exercícios, pausas, zonas." },
];
const DIAS = [0, 1, 2, 3, 4, 5, 6];

export function Plano({ p, id, recarregar }) {
  const falha = useFalha();
  const [form, setForm] = useState(null); // {sessao} | {treino} | "colar"
  const [tudo, setTudo] = useState(false);
  const atual = segundaDe(p.hoje);
  const ultima = p.sessoes.length ? segundaDe(p.sessoes.at(-1).data) : atual;
  const primeira = p.sessoes.length ? segundaDe(p.sessoes[0].data) : atual;
  const desde = tudo || primeira > atual ? primeira : [primeira, somarDias(atual, -7)].sort()[1];
  const semanas = [];
  for (let s = desde; s <= (ultima > atual ? ultima : atual); s = somarDias(s, 7)) semanas.push(s);
  const fechar = () => setForm(null);

  async function excluir(s) {
    if (!window.confirm(`Tirar do plano: ${TIPO[s.tipo]} de ${diaMes(s.data)}?`)) return;
    try { await api.papa.excluir(id, "sessoes", s.id); recarregar(); }
    catch (e) { falha("PAPA_SESSAO_FALHOU", "Não foi possível tirar a sessão.", e); }
  }

  return (
    <div className={`${styles.palco} ${styles.pilha}`}>
      <div className={styles.cabeca}>
        <div>
          <h1>{p.plano?.nome ?? "Plano de treino"}</h1>
          <p>{[p.plano?.objetivo, p.plano?.prova_data && `Prova em ${dataLonga(p.plano.prova_data)}`].filter(Boolean).join(" · ") || "O plano é seu ou do seu treinador. O Papa-léguas guarda e compara com o que você treinou."}</p>
        </div>
        <div className={styles.acoes}>
          <Button icon={<Icon name="plus" />} onClick={() => setForm({ sessao: { data: p.hoje, tipo: "LEVE" } })}>Sessão</Button>
          <Button variant="primary" onClick={() => setForm("colar")}>Colar plano</Button>
        </div>
      </div>
      {p.sessoes.length === 0 && (
        <EmptyState icon="calendar" title="Sem plano por enquanto"
          description="Cole aqui o texto do seu plano, ou mande para o Papa-léguas no WhatsApp."
          action={<Button variant="primary" onClick={() => setForm("colar")}>Colar plano</Button>} />
      )}
      {p.sessoes.length > 0 && desde > primeira && <Button size="sm" variant="ghost" className={styles.anteriores} onClick={() => setTudo(true)}>Ver semanas anteriores</Button>}
      {p.sessoes.length > 0 && semanas.map((inicio) => (
        <Semana key={inicio} inicio={inicio} p={p} atual={inicio === atual} aoAbrir={(sessao) => setForm({ sessao })} aoExcluir={excluir}
          aoFazer={(s) => setForm({ treino: { data: s.data <= p.hoje ? s.data : p.hoje, tipo: s.tipo, sessao_id: s.id, distancia_m: s.distancia_m } })} />
      ))}

      {form === "colar" && <ColarPlano p={p} id={id} aoFechar={fechar} aoSalvar={recarregar} />}
      {form?.treino && <FormTreino p={p} id={id} treino={form.treino} aoFechar={fechar} aoSalvar={recarregar} />}
      {form?.sessao && (
        <Formulario titulo={form.sessao.id ? "Editar sessão" : "Nova sessão"} campos={CAMPOS} inicial={sessaoParaForm(form.sessao)} aoFechar={fechar}
          aoSalvar={async (v) => {
            const m = form.sessao.id ? mudancas(semMetros(sessaoParaForm(form.sessao)), semMetros(v)) : semMetros(v);
            if (!form.sessao.id) await api.papa.criar(id, "sessoes", m);
            else if (Object.keys(m).length) await api.papa.editar(id, "sessoes", form.sessao.id, m);
            fechar();
            recarregar();
          }} />
      )}
    </div>
  );
}

/** "8 km, 5:46/km"; "Parcial: 4 km"; e o dia, quando o treino não foi no dia da sessão. */
function feito(s) {
  if (!s.treino) return "";
  const { data } = s.treino;
  const medida = [medidasDoTreino(s.treino)[0], ritmoDoTreino(s.treino), data !== s.data && `na ${diaSemana(data)}`.replace("na sáb", "no sáb").replace("na dom", "no dom")].filter(Boolean).join(", ");
  return s.status === "PARCIAL" && medida ? `Parcial: ${medida}` : medida;
}

function Semana({ inicio, p, atual, aoAbrir, aoExcluir, aoFazer }) {
  const fim = somarDias(inicio, 6);
  const dela = p.sessoes.filter((s) => s.data >= inicio && s.data <= fim);
  const previsto = dela.reduce((s, x) => s + (modalidadeDe(x) === "CORRIDA" ? x.distancia_m ?? 0 : 0), 0);
  const feitas = dela.filter((s) => s.treino).length;
  return (
    <section className={`${styles.semana} ${atual ? styles.semanaAtual : ""}`}>
      <h2>{diaMes(inicio)} a {diaMes(fim)}{atual && <em>esta semana</em>}
        <span>{[previsto > 0 && `${comKm(previsto)}${dela.every((s) => modalidadeDe(s) === "CORRIDA") ? "" : " de corrida"}`, dela.length ? (inicio <= p.hoje ? `${feitas} de ${dela.length} feitas` : `${dela.length} ${dela.length === 1 ? "sessão" : "sessões"}`) : "sem sessões"].filter(Boolean).join(" · ")}</span></h2>
      <ol>
        {DIAS.map((n) => {
          const dia = somarDias(inicio, n);
          const sessoes = dela.filter((s) => s.data === dia);
          const soltos = p.treinos.filter((t) => t.data === dia && !t.sessao_id);
          return (
            <li key={dia} className={`${dia === p.hoje ? styles.hoje : ""} ${sessoes.length || soltos.length ? "" : styles.livre}`}>
              <time dateTime={dia}>{diaSemana(dia)} <b>{dia.slice(8)}</b></time>
              {sessoes.map((s) => (
                <article key={s.id} data-status={s.status}>
                  <button type="button" className={styles.sessao} onClick={() => aoAbrir(s)}>
                    <b>{TIPO[s.tipo]}</b><span>{alvo(s)}</span>{detalhe(s) && <small>{s.descricao}</small>}
                  </button>
                  <footer>
                    <span className={styles.status}>{STATUS[s.status].icone && <Icon name={STATUS[s.status].icone} size={13} />}
                      {feito(s) || STATUS[s.status].rotulo}</span>
                    {!s.treino && s.data <= somarDias(p.hoje, 6) && <IconButton size="sm" aria-label={`Marcar como feita: ${TIPO[s.tipo]} de ${diaMes(s.data)}`} onClick={() => aoFazer(s)}><Icon name="check" /></IconButton>}
                    <IconButton size="sm" tone="danger" aria-label={`Tirar do plano: ${TIPO[s.tipo]} de ${diaMes(s.data)}`} onClick={() => aoExcluir(s)}><Icon name="trash" /></IconButton>
                  </footer>
                </article>
              ))}
              {soltos.map((t) => <p key={t.id} className={styles.solto}><b>{nomeDoTreino(t)}</b> {medidasDoTreino(t)[0]}<small>fora do plano</small></p>)}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

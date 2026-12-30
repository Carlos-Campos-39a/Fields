import { useState } from "react";
import { api, codigoDe } from "../api.js";
import { useFalha } from "../lib/useFalha.js";
import { Formulario } from "../pat/Formulario.jsx";
import { Button, EmptyState, Icon, IconButton } from "../ui/index.js";
import { comKm } from "./formato.js";
import styles from "./Papa.module.css";

const CAMPOS = [
  { nome: "nome", rotulo: "Nome", obrigatorio: true, largo: true },
  { nome: "km_inicial", rotulo: "Já rodou (km)", tipo: "numero", ajuda: "Antes de entrar aqui." },
  { nome: "limite_km", rotulo: "Trocar com (km)", tipo: "numero", ajuda: "Vazio: 600 km." },
  { nome: "principal", rotulo: "É o do dia a dia: treino sem tênis escolhido vai para ele", tipo: "sim", padrao: false },
];

export function Tenis({ p, id, recarregar }) {
  const falha = useFalha();
  const [form, setForm] = useState(null);

  async function mudar(t, dados) {
    try { await api.papa.editar(id, "tenis", t.id, dados); recarregar(); }
    catch (e) { falha("PAPA_TENIS_FALHOU", "Não foi possível mudar o tênis.", e); }
  }
  async function excluir(t) {
    if (!window.confirm(`Excluir “${t.nome}”?`)) return;
    try { await api.papa.excluir(id, "tenis", t.id); recarregar(); }
    catch (e) { falha("PAPA_TENIS_FALHOU", codigoDe(e) === "TENIS_EM_USO" ? "Esse tênis tem treinos. Aposente em vez de excluir." : "Não foi possível excluir o tênis.", e); }
  }

  return (
    <div className={`${styles.palco} ${styles.pilha}`}>
      <div className={styles.cabeca}>
        <div><h1>Tênis</h1><p>Quanto cada par já rodou, e quando é hora de trocar.</p></div>
        <Button variant="primary" icon={<Icon name="plus" />} onClick={() => setForm({})}>Novo tênis</Button>
      </div>
      {p.tenis.length === 0 && <EmptyState icon="footprints" title="Nenhum tênis" description="Cadastre o seu e cada treino soma os km nele." />}
      <ul className={styles.grade}>
        {p.tenis.map((t) => (
          <li key={t.id} className={`${styles.tenis} ${t.aposentado ? styles.apagado : ""}`}>
            <h2>{t.nome}</h2>
            <p>{t.aposentado ? "Aposentado" : t.uso >= 1 ? "Passou do limite" : t.uso >= 0.9 ? "Perto do limite" : t.principal ? "Do dia a dia" : "Em uso"}</p>
            <strong>{comKm(t.km * 1000)}<small> de {comKm(t.limite_km * 1000)}</small></strong>
            <i className={t.uso >= 0.9 ? styles.noLimite : ""} style={{ "--parte": `${Math.min(t.uso, 1) * 100}%` }} aria-hidden="true" />
            <footer>
              <Button size="sm" onClick={() => mudar(t, { aposentado: !t.aposentado })}>{t.aposentado ? "Voltar a usar" : "Aposentar"}</Button>
              <span>
                <IconButton size="sm" aria-label={`Editar ${t.nome}`} onClick={() => setForm(t)}><Icon name="pencil" /></IconButton>
                <IconButton size="sm" tone="danger" aria-label={`Excluir ${t.nome}`} onClick={() => excluir(t)}><Icon name="trash" /></IconButton>
              </span>
            </footer>
          </li>
        ))}
      </ul>
      {form && (
        <Formulario titulo={form.id ? "Editar tênis" : "Novo tênis"} campos={CAMPOS} inicial={form} aoFechar={() => setForm(null)}
          aoSalvar={async (v) => {
            await (form.id ? api.papa.editar(id, "tenis", form.id, v) : api.papa.criar(id, "tenis", v));
            setForm(null);
            recarregar();
          }} />
      )}
    </div>
  );
}

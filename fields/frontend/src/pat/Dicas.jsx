import { useState } from "react";
import { api } from "../api.js";
import { Button, EmptyState, Icon, IconButton, useToast } from "../ui/index.js";
import { useFalha } from "../lib/useFalha.js";
import { Formulario } from "./Formulario.jsx";
import { Espera } from "./pecas.jsx";
import { useDados } from "./usePat.js";
import styles from "./Pat.module.css";

export function Dicas() {
  const toast = useToast();
  const falha = useFalha();
  const { dados, erro, recarregar } = useDados(
    () => Promise.all([api.pat.dicas(), api.pat.locais()]).then(([d, l]) => ({ ...d, ...l })), "dicas",
  );
  const [form, setForm] = useState(null);
  if (!dados) return <Espera erro={erro} aoTentar={recarregar} />;
  const campos = [
    { nome: "titulo", rotulo: "Título", obrigatorio: true, largo: true },
    { nome: "texto", rotulo: "Dica", tipo: "area", obrigatorio: true, largo: true },
    { nome: "bairro", rotulo: "Bairro", ajuda: "Quem é do bairro vê primeiro." },
    { nome: "local_id", rotulo: "Sobre um lugar", tipo: "escolha", opcoes: dados.locais.map((l) => [l.id, l.nome]) },
    { nome: "tags", rotulo: "Etiquetas", tipo: "lista", largo: true, ajuda: "Separe por vírgula." },
    { nome: "ativa", rotulo: "Ativa: a Pat pode contar", tipo: "sim" },
  ];

  async function excluir(d) {
    if (!window.confirm(`Excluir a dica “${d.titulo}”?`)) return;
    try { await api.pat.excluirDica(d.id); recarregar(); }
    catch (e) { falha("PAT_EXCLUIR_FALHOU", "Não foi possível excluir a dica.", e); }
  }

  return (
    <div className={styles.pilha}>
      <div className={styles.cabeca}>
        <div><h1>Dicas</h1><p>O que só quem conhece sabe. A Pat conta na conversa e na página de cada pessoa.</p></div>
        <Button variant="primary" icon={<Icon name="plus" />} onClick={() => setForm({})}>Nova dica</Button>
      </div>
      {dados.dicas.length === 0 ? (
        <EmptyState icon="bulb" title="Nenhuma dica" description="Melhor horário, onde estacionar, o prato que ninguém pede e deveria." />
      ) : (
        <div className={styles.gradeLarga}>
          {dados.dicas.map((d) => (
            <article key={d.id} className={`${styles.dica} ${d.ativa ? "" : styles.inativa}`}>
              <h3>{d.titulo}</h3>
              <p>{d.texto}</p>
              <footer>
                <span>{[!d.ativa && "Pausada", d.local_nome, d.bairro].filter(Boolean).join(" · ")}</span>
                <span className={styles.acoes}>
                  <IconButton size="sm" aria-label={`Editar ${d.titulo}`} onClick={() => setForm(d)}><Icon name="pencil" /></IconButton>
                  <IconButton size="sm" tone="danger" aria-label={`Excluir ${d.titulo}`} onClick={() => excluir(d)}><Icon name="trash" /></IconButton>
                </span>
              </footer>
            </article>
          ))}
        </div>
      )}
      {form && (
        <Formulario titulo={form.id ? "Editar dica" : "Nova dica"} campos={campos} inicial={form} aoFechar={() => setForm(null)}
          aoSalvar={async (v) => {
            await (form.id ? api.pat.editarDica(form.id, v) : api.pat.criarDica(v));
            setForm(null);
            recarregar();
            toast.show({ message: "Dica salva.", tone: "success" });
          }} />
      )}
    </div>
  );
}

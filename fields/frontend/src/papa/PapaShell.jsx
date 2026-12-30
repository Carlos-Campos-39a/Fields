import { useState } from "react";
import { api } from "../api.js";
import { ThemeToggle } from "../layout/ThemeToggle.jsx";
import { Espera } from "../pat/pecas.jsx";
import { useDados } from "../pat/usePat.js";
import { EmptyState, Icon } from "../ui/index.js";
import { Conquistas } from "./Conquistas.jsx";
import { Modalidades } from "./Modalidades.jsx";
import { Painel } from "./Painel.jsx";
import { Plano } from "./Plano.jsx";
import { Tenis } from "./Tenis.jsx";
import { Treinos } from "./Treinos.jsx";
import { corredorSalvo, linkPapa, salvarCorredor, usePapaMarca } from "./usePapa.js";
import styles from "./Papa.module.css";

const SECOES = [
  { chave: "", rotulo: "Painel", Tela: Painel },
  { chave: "treinos", rotulo: "Treinos", Tela: Treinos },
  { chave: "plano", rotulo: "Plano", Tela: Plano },
  { chave: "modalidades", rotulo: "Modalidades", Tela: Modalidades },
  { chave: "conquistas", rotulo: "Conquistas", Tela: Conquistas },
  { chave: "tenis", rotulo: "Tênis", Tela: Tenis },
];

/** A casca do Papa-léguas: outro produto, com marca e navegação próprias, dentro da sessão do Fields'. */
export function PapaShell({ rota }) {
  usePapaMarca("Papa-léguas · Treinos");
  const [secao = "", sub] = (rota.id ?? "").split("/");
  const atual = SECOES.find((s) => s.chave === secao) ?? SECOES[0];
  const { dados: lista, erro, recarregar } = useDados(api.papa.corredores, "corredores", 30_000);
  const [escolhido, setEscolhido] = useState(corredorSalvo);
  const corredores = lista?.corredores ?? [];
  const corredor = corredores.find((c) => c.id === escolhido) ?? corredores[0];

  return (
    <div className={styles.papa}>
      <header className={styles.topo}>
        <a className={styles.marca} href={linkPapa("")} aria-label="Papa-léguas, início">Papa-léguas</a>
        <nav aria-label="Seções do Papa-léguas" className={styles.abas}>
          {SECOES.map((s) => (
            <a key={s.chave} href={linkPapa(s.chave)} aria-current={s === atual ? "page" : undefined}>{s.rotulo}</a>
          ))}
        </nav>
        <div className={styles.topoFim}>
          {corredores.length > 1 && (
            <select aria-label="Corredor" value={corredor.id} onChange={(e) => { setEscolhido(e.target.value); salvarCorredor(e.target.value); }}>
              {corredores.map((c) => <option key={c.id} value={c.id}>{c.nome ?? `Final ${c.wa_id.slice(-4)}`}</option>)}
            </select>
          )}
          <ThemeToggle className={styles.tema} />
          <a className={styles.voltar} href="#/" aria-label="Voltar ao Fields'"><Icon name="chevron-left" size={14} /><span>Fields'</span></a>
        </div>
      </header>
      {!lista ? <Espera erro={erro} aoTentar={recarregar} />
        : corredor ? <DoCorredor key={corredor.id} id={corredor.id} Tela={atual.Tela} sub={sub} />
          : (
            <EmptyState icon="footprints" title="Ninguém na pista ainda"
              description="Mande “Oi Papa-léguas” no WhatsApp e conte um treino. Ele aparece aqui na hora." />
          )}
    </div>
  );
}

/** Uma leitura só traz o corredor inteiro: trocar de aba não espera a rede. */
function DoCorredor({ id, Tela, sub }) {
  const { dados: p, erro, recarregar } = useDados(() => api.papa.corredor(id), id, 15_000);
  return p ? <Tela p={p} id={id} sub={sub} recarregar={recarregar} /> : <Espera erro={erro} aoTentar={recarregar} />;
}

import { api, codigoDe } from "../api.js";
import { EmptyState } from "../ui/index.js";
import { RESTRICOES } from "./formato.js";
import { Atividade, Bilhete, CartaoLocal, Espera, Secao } from "./pecas.jsx";
import { useDados, usePatMarca } from "./usePat.js";
import styles from "./Pat.module.css";

/** "#/p/<token>" → o token, ou null. O token fica no hash: o servidor do front nunca o recebe. */
export const tokenDoCliente = (hash) => /^#\/p\/([A-Za-z0-9._-]+)\/?$/.exec(hash ?? "")?.[1] ?? null;

const Lugares = ({ titulo, locais }) => locais.length > 0 && (
  <Secao titulo={titulo}>
    <div className={styles.grade}>
      {locais.map((l) => <CartaoLocal key={l.id} local={l} href={l.maps_url} externo />)}
    </div>
  </Secao>
);

/** O que a pessoa já fez com a Pat, sem login: a credencial é o link pessoal. Só leitura. */
export function PaginaCliente({ token }) {
  usePatMarca("Pat · Seus lugares");
  const { dados: d, erro, recarregar } = useDados(() => api.clientePat(token), token);
  const vencido = erro && codigoDe(erro) === "NAO_ENCONTRADO";
  const gostos = d ? [...(d.preferencias?.restricoes ?? []).map((r) => RESTRICOES[r] ?? r), ...(d.preferencias?.gostos ?? [])] : [];

  return (
    <div className={styles.cliente}>
      <header className={styles.clienteTopo}>
        <div>
          <span className={styles.marca}>pat</span>
          <h1>{d ? `${d.nome ? `${d.nome}, seus` : "Seus"} lugares estão aqui` : "Seus lugares"}</h1>
          {d && <p>{gostos.length
            ? `Escolhas pensadas para você: ${gostos.join(", ").toLowerCase()}${d.bairro ? `, perto de ${d.bairro}` : ""}.`
            : "Conte à Pat no WhatsApp do que você gosta, e as sugestões ficam com a sua cara."}</p>}
        </div>
      </header>
      <main className={styles.clienteCorpo}>
        {vencido ? (
          <EmptyState icon="link" title="Este link não vale mais" description="Peça um novo à Pat no WhatsApp: “me manda meu link”." />
        ) : !d ? <Espera erro={erro} aoTentar={recarregar} /> : (
          <div className={styles.pilha}>
            {d.cupons.length > 0 && (
              <Secao titulo="Seus cupons">
                <div className={styles.gradeLarga}>{d.cupons.map((k, i) => <Bilhete key={i} {...k} />)}</div>
              </Secao>
            )}
            <Lugares titulo="Favoritos" locais={d.favoritos} />
            <Lugares titulo="Sugestões para você" locais={d.sugestoes} />
            <Lugares titulo="A Pat já te indicou" locais={d.indicados} />
            {d.dicas.length > 0 && (
              <Secao titulo="Dicas">
                <div className={styles.gradeLarga}>
                  {d.dicas.map((x) => (
                    <article key={x.id} className={styles.dica}><h3>{x.titulo}</h3><p>{x.texto}</p>
                      {(x.local_nome || x.bairro) && <footer>{[x.local_nome, x.bairro].filter(Boolean).join(" · ")}</footer>}
                    </article>
                  ))}
                </div>
              </Secao>
            )}
            <Secao titulo="O que você já fez">
              {d.historico.length ? <Atividade itens={d.historico} /> : <p className={styles.vazioLinha}>Ainda nada. Peça um lugar à Pat no WhatsApp.</p>}
            </Secao>
          </div>
        )}
      </main>
    </div>
  );
}

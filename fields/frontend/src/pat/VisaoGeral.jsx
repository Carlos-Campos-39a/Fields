import { api } from "../api.js";
import { Button, EmptyState } from "../ui/index.js";
import { Atividade, Espera, Secao } from "./pecas.jsx";
import { linkPat, useDados } from "./usePat.js";
import styles from "./Pat.module.css";

export function VisaoGeral({ irPara }) {
  const { dados: r, erro, recarregar } = useDados(api.pat.resumo, "resumo", 15_000);
  if (!r) return <Espera erro={erro} aoTentar={recarregar} />;

  const maior = r.mais_indicados[0]?.indicacoes ?? 1;
  return (
    <div className={styles.pilha}>
      <div className={styles.cabeca}>
        <div>
          <h1>Como a Pat está indo</h1>
          <p>Últimos {r.dias} dias, direto das conversas no WhatsApp.</p>
        </div>
      </div>

      {r.locais === 0 && (
        <EmptyState icon="utensils" title="O catálogo está vazio"
          description="A Pat só indica o que está cadastrado aqui. Comece pelos lugares que você recomendaria a um amigo."
          action={<Button variant="primary" onClick={() => irPara("catalogo", "novo")}>Cadastrar o primeiro lugar</Button>} />
      )}

      <dl className={styles.numeros}>
        <div><dt>indicações feitas</dt><dd>{r.indicacoes}</dd></div>
        <div><dt>pessoas atendidas</dt><dd>{r.pessoas}</dd></div>
        <div><dt>buscas</dt><dd>{r.buscas}</dd></div>
        <div><dt>cupons entregues</dt><dd>{r.cupons}</dd></div>
      </dl>

      {r.locais_sem_coordenadas > 0 && (
        <p className={styles.lembrete}>
          <span>{r.locais_sem_coordenadas === 1 ? "1 lugar está" : `${r.locais_sem_coordenadas} lugares estão`} sem localização e
            não {r.locais_sem_coordenadas === 1 ? "entra" : "entram"} na conta de distância do “perto de mim”.</span>
          <a href={linkPat("catalogo")}>Completar no catálogo</a>
        </p>
      )}
      {r.buscas_sem_resultado > 0 && (
        <p className={styles.lembrete}>
          <span>{r.buscas_sem_resultado === 1 ? "1 busca ficou" : `${r.buscas_sem_resultado} buscas ficaram`} sem
            nenhum resultado. A atividade abaixo mostra o que faltou.</span>
        </p>
      )}

      <div className={styles.duas}>
        <Secao titulo="Atividade recente">
          {r.atividade.length === 0
            ? <p className={styles.vazioLinha}>Nada ainda. Mande “Oi Pat” no WhatsApp e peça um lugar: a conversa aparece aqui.</p>
            : <Atividade itens={r.atividade} aoNomear={(i) => (
                <><a className={styles.nome} href={linkPat("pessoas", i.contato_id)}>{i.contato_nome ?? "Sem nome"}</a>{" · "}</>
              )} />}
        </Secao>
        <Secao titulo="Mais indicados">
          {r.mais_indicados.length === 0 ? <p className={styles.vazioLinha}>Aparecem aqui os lugares que a Pat mais recomenda.</p> : (
            <ol className={styles.barras}>
              {r.mais_indicados.map((l) => (
                <li key={l.id}>
                  <a href={linkPat("catalogo", l.id)}>
                    <span>{l.nome}</span><span>{l.indicacoes}</span>
                    <i style={{ "--parte": `${(l.indicacoes / maior) * 100}%` }} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ol>
          )}
        </Secao>
      </div>
    </div>
  );
}

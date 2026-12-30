import { Button, EmptyState, Icon, Spinner } from "../ui/index.js";
import { cifroes, dataCurta, descrever, nota, quando, reais, TIPO } from "./formato.js";
import styles from "./pecas.module.css";

// As peças que a aba do operador e a página do cliente dividem.

/** O estado de uma leitura: girando, falhou (com saída) ou nada. */
export function Espera({ erro, aoTentar }) {
  if (!erro) return <div className={styles.espera}><Spinner size={20} label="Carregando" /></div>;
  return (
    <EmptyState
      icon="alert"
      title="Não deu para carregar"
      description="Confira a conexão e tente de novo."
      action={<Button onClick={aoTentar}>Tentar de novo</Button>}
    />
  );
}

export function Foto({ local, className = "" }) {
  return (
    <div className={`${styles.foto} ${local.foto_url ? "" : styles.semFoto} ${className}`}>
      <Icon name={TIPO[local.tipo]?.icone ?? "utensils"} size={34} />
      {local.foto_url && (
        <img src={local.foto_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.hidden = true; }} />
      )}
    </div>
  );
}

/** Nota, preço e cupom, na mesma ordem em todo lugar. */
export function Selos({ local }) {
  return (
    <div className={styles.selos}>
      {local.nota !== null && (
        <span className={styles.nota} title={`${local.avaliacoes} ${local.avaliacoes === 1 ? "avaliação" : "avaliações"}`}>
          <Icon name="star" size={12} />{nota(local.nota)}
        </span>
      )}
      {local.faixa_preco && <span className={styles.selo}>{cifroes(local.faixa_preco)}</span>}
      {local.preco_medio !== null && <span className={styles.selo}>{reais(local.preco_medio)} por pessoa</span>}
      {local.tem_cupom && <span className={styles.seloCupom}><Icon name="ticket" size={12} />Cupom</span>}
    </div>
  );
}

export function subtitulo(l) {
  const data = l.data_evento && `${dataCurta(l.data_evento)}${l.hora_evento ? `, ${l.hora_evento}` : ""}`;
  return [data, l.cozinha ?? TIPO[l.tipo]?.rotulo, l.bairro].filter(Boolean).join(" · ");
}

/** O cartão do local. Com `href`, o cartão inteiro é o link; `aviso` é um selo sobre a foto. */
export function CartaoLocal({ local, href, externo = false, aviso }) {
  const Raiz = href ? "a" : "div";
  return (
    <Raiz className={styles.cartao} {...(href ? { href } : {})} {...(href && externo ? { target: "_blank", rel: "noreferrer" } : {})}>
      <Foto local={local} />
      {aviso && <span className={styles.aviso}>{aviso}</span>}
      <div className={styles.cartaoCorpo}>
        <h3>{local.nome}</h3>
        <p>{subtitulo(local)}</p>
        <Selos local={local} />
      </div>
    </Raiz>
  );
}

/** O cupom como bilhete destacável. `rodape` e `acoes` são do operador. */
export function Bilhete({ beneficio, codigo, local, validade, apagado = false, rodape, acoes }) {
  return (
    <article className={`${styles.bilhete} ${apagado ? styles.apagado : ""}`}>
      <div className={styles.bilheteCorpo}>
        <strong>{beneficio}</strong>
        <span>{local}</span>
        <small>{rodape ?? (validade ? `Vale até ${dataCurta(validade)}` : "Sem data para acabar")}</small>
      </div>
      <div className={styles.bilheteCodigo}>
        <code>{codigo}</code>
        {acoes}
      </div>
    </article>
  );
}

/** A linha do tempo do que aconteceu. */
export function Atividade({ itens, aoNomear }) {
  return (
    <ol className={styles.atividade}>
      {itens.map((i, n) => {
        const { icone, texto } = descrever(i);
        return (
          <li key={i.id ?? n}>
            <span className={i.tipo === "CUPOM" ? styles.pontoCupom : styles.ponto}><Icon name={icone} size={14} /></span>
            <span>{aoNomear?.(i)}{texto}</span>
            <time dateTime={i.criado_em}>{quando(i.criado_em)}</time>
          </li>
        );
      })}
    </ol>
  );
}

export function Secao({ titulo, acao, children }) {
  return (
    <section className={styles.secao}>
      <header><h2>{titulo}</h2>{acao}</header>
      {children}
    </section>
  );
}

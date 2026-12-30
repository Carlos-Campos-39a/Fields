import { useLayoutEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { Button, ConfirmDialog, EmptyState, Icon, useToast } from "../ui/index.js";
import { useEhMobile } from "../lib/useEhMobile.js";
import { useFalha } from "../lib/useFalha.js";
import { diaDe, horaDe, quando, reais, RESTRICOES, telefone } from "./formato.js";
import { Atividade, Espera, Secao } from "./pecas.jsx";
import { linkPat, useDados } from "./usePat.js";
import styles from "./Pat.module.css";

export function Pessoas({ id, irPara }) {
  const ehMobile = useEhMobile();
  const { dados, erro, recarregar } = useDados(api.pat.contatos, "contatos", 8000);
  if (!dados) return <Espera erro={erro} aoTentar={recarregar} />;
  if (dados.contatos.length === 0) {
    return <EmptyState icon="message" title="Ninguém falou com a Pat ainda"
      description="Mande “Oi Pat” no WhatsApp. A conversa, as preferências e os lugares indicados aparecem aqui na hora." />;
  }
  // No computador, a mais recente já vem aberta; no celular, a lista é a tela.
  const aberto = id ?? (ehMobile ? null : dados.contatos[0].id);
  return (
    <div className={styles.pessoas}>
      {(!ehMobile || !aberto) && (
        <ul className={styles.lista} aria-label="Pessoas">
          {dados.contatos.map((c) => (
            <li key={c.id}>
              <a href={linkPat("pessoas", c.id)} aria-current={c.id === aberto ? "true" : undefined}>
                <strong>{c.nome ?? telefone(c.wa_id)}</strong><time dateTime={c.ultima_em}>{quando(c.ultima_em)}</time>
                <p>{c.ultimo_papel === "PAT" && "Pat: "}{c.ultima_mensagem}</p>
              </a>
            </li>
          ))}
        </ul>
      )}
      {aberto && <Ficha key={aberto} id={aberto} ehMobile={ehMobile} aoExcluir={() => { irPara("pessoas", null, { substituir: true }); recarregar(); }} />}
    </div>
  );
}

function Conversa({ mensagens }) {
  const ref = useRef(null);
  const ultima = mensagens.at(-1)?.id;
  // Mensagem nova desce a conversa; reler sem novidade não tira a pessoa de onde ela estava lendo.
  useLayoutEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [ultima]);
  return (
    <div ref={ref} className={styles.conversa} tabIndex={0} role="log" aria-label="Conversa no WhatsApp">
      {mensagens.map((m, i) => {
        const doDia = diaDe(m.criado_em);
        const mudouODia = i === 0 || diaDe(mensagens[i - 1].criado_em) !== doDia;
        return [
          mudouODia && <span key={`d${m.id}`} className={styles.dia}>{doDia}</span>,
          <div key={m.id} className={`${styles.balao} ${m.papel === "PAT" ? styles.daPat : styles.dela}`}>
            {m.texto}<time dateTime={m.criado_em}>{m.tipo === "AUDIO" && "Áudio, "}{horaDe(m.criado_em)}</time>
          </div>,
        ];
      })}
    </div>
  );
}

const LOCALIZACAO = { ATUAL: "Compartilhada há menos de 3 h", ANTIGA: "Compartilhada, já venceu", NENHUMA: "Não compartilhada" };

function Ficha({ id, ehMobile, aoExcluir }) {
  const toast = useToast();
  const falha = useFalha();
  const { dados, erro, recarregar } = useDados(() => api.pat.contato(id), id, 4000);
  const [pergunta, setPergunta] = useState(null); // "excluir" | "renovar"
  const [ocupado, setOcupado] = useState(false);
  if (!dados) return <Espera erro={erro} aoTentar={recarregar} />;
  const { contato: c, mensagens, historico, link } = dados;
  const p = c.preferencias ?? {};
  const gostos = [
    ...(p.restricoes ?? []).map((r) => RESTRICOES[r] ?? r), ...(p.gostos ?? []),
    p.orcamento && `até ${reais(p.orcamento)}`, c.bairro,
  ].filter(Boolean);

  async function copiar() {
    try { await navigator.clipboard.writeText(link); toast.show({ message: "Link copiado.", tone: "success" }); }
    catch (e) { falha("PAT_COPIAR_FALHOU", "O navegador não deixou copiar o link.", e); }
  }
  async function confirmar() {
    setOcupado(true);
    try {
      if (pergunta === "excluir") { await api.pat.excluirContato(id); toast.show("Dados apagados."); aoExcluir(); return; }
      await api.pat.renovarLink(id);
      await recarregar();
      toast.show({ message: "Link novo criado. O antigo parou de funcionar.", tone: "success" });
    } catch (e) { falha("PAT_CONTATO_FALHOU", "Não foi possível concluir.", e); }
    setOcupado(false);
    setPergunta(null);
  }

  return (
    <div className={styles.ficha}>
      {ehMobile && <a className={styles.voltarLista} href={linkPat("pessoas")}><Icon name="chevron-left" size={14} />Pessoas</a>}
      <div className={styles.cabeca}>
        <div><h1>{c.nome ?? "Sem nome"}</h1><p>{telefone(c.wa_id)}, desde {diaDe(c.criado_em)}</p></div>
        <div className={styles.acoes}>
          {link && <Button icon={<Icon name="link" />} onClick={copiar}>Copiar link da pessoa</Button>}
          {link && <Button variant="ghost" onClick={() => setPergunta("renovar")}>Trocar link</Button>}
          <Button variant="ghost" onClick={() => setPergunta("excluir")}>Apagar dados</Button>
        </div>
      </div>
      <div className={styles.fichaCorpo}>
        <Secao titulo="Conversa"><Conversa mensagens={mensagens} /></Secao>
        <div className={styles.pilha}>
          <Secao titulo="O que a Pat sabe">
            {gostos.length ? <div className={styles.gostos}>{gostos.map((g) => <span key={g}>{g}</span>)}</div>
              : <p className={styles.vazioLinha}>Nenhuma preferência contada ainda.</p>}
            <p className={styles.vazioLinha}>Localização: {LOCALIZACAO[c.localizacao]}</p>
          </Secao>
          <Secao titulo="O que já fez">
            {historico.length ? <Atividade itens={historico} /> : <p className={styles.vazioLinha}>Só conversa por enquanto.</p>}
          </Secao>
        </div>
      </div>
      <ConfirmDialog open={pergunta !== null} busy={ocupado} onConfirm={confirmar} onCancel={() => setPergunta(null)}
        tone={pergunta === "excluir" ? "danger" : "default"}
        title={pergunta === "excluir" ? "Apagar os dados desta pessoa?" : "Trocar o link pessoal?"}
        description={pergunta === "excluir"
          ? "Conversa, preferências, favoritos, cupons e avaliações somem de vez. Não dá para desfazer."
          : "O link atual para de abrir na hora. A Pat passa a mandar o novo."}
        confirmLabel={pergunta === "excluir" ? "Apagar" : "Trocar link"} />
    </div>
  );
}

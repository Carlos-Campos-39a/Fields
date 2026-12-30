import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api.js";
import { avisar, camposDoErro } from "../lib/log.js";
import { useGuardaDeSaida } from "../lib/useHashRoute.js";
import campo from "../pat/Formulario.module.css";
import { Button, Icon, IconButton, useToast } from "../ui/index.js";
import { TIPO, dataCurta, segundaDe } from "./formato.js";
import styles from "./Papa.module.css";

const EXEMPLO = "Semana 1\nTerça: 6 km leve a 6:10/km\nQuinta: 8x400m com 1 min de pausa\nDomingo: longão 14 km\n\nou com datas:\n12/01 6 km leve";
const MODOS = [["NOVO", "Começar um plano novo (o atual é arquivado)"], ["ACRESCENTAR", "Somar ao plano atual"], ["SUBSTITUIR_SEMANAS", "Trocar só as semanas coladas"]];

/** Colar → conferir → salvar. O que não deu para ler fica à vista: nada some calado. */
export function ColarPlano({ p, id, aoFechar, aoSalvar }) {
  const toast = useToast();
  const dialogo = useRef(null);
  const base = useId();
  const [v, setV] = useState({ texto: "", inicio: segundaDe(p.hoje), modo: "NOVO", nome: "", prova_data: "" });
  const [lido, setLido] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);
  useGuardaDeSaida(Boolean(v.texto) && !ocupado);

  useEffect(() => {
    const d = dialogo.current;
    const antes = document.activeElement;
    if (!d.open) d.showModal();
    return () => { d.close(); antes?.focus?.({ preventScroll: true }); };
  }, []);

  const liga = (nome) => ({ id: `${base}-${nome}`, value: v[nome], onChange: (e) => setV({ ...v, [nome]: e.target.value }) });
  const sair = () => { if (!ocupado && (!v.texto || window.confirm("Descartar o plano colado?"))) aoFechar(); };
  async function tentar(fn) {
    setOcupado(true);
    setErro(null);
    try { await fn(); }
    catch (e) { avisar("PAPA_PLANO_FALHOU", "a API não aceitou o plano", camposDoErro(e)); setErro("Não deu certo. Confira os dados e tente de novo."); setOcupado(false); }
  }
  const ler = () => tentar(async () => { setLido(await api.papa.lerPlano(v.texto, v.inicio)); setOcupado(false); });
  const salvar = () => tentar(async () => {
    const r = await api.papa.salvarPlano(id, { modo: p.plano ? v.modo : "NOVO", nome: v.nome.trim() || null, prova_data: v.prova_data || null, sessoes: lido.sessoes });
    aoFechar();
    aoSalvar();
    toast.show({ message: `Plano salvo: ${r.gravadas} ${r.gravadas === 1 ? "sessão" : "sessões"}.`, tone: "success" });
  });

  return (
    <dialog ref={dialogo} className={campo.dialogo} aria-labelledby={`${base}-t`} onCancel={(e) => { e.preventDefault(); sair(); }}>
      <form className={campo.form} onSubmit={(e) => { e.preventDefault(); (lido ? salvar : ler)(); }}>
        <h2 id={`${base}-t`}>{lido ? "Confira antes de salvar" : "Colar plano"}</h2>
        {!lido ? (
          <div className={campo.campos}>
            <div className={`${campo.campo} ${campo.largo}`}>
              <label htmlFor={`${base}-texto`}>O plano, uma sessão por linha</label>
              <textarea rows={11} required maxLength={40000} placeholder={EXEMPLO} {...liga("texto")} />
            </div>
            <div className={campo.campo}>
              <label htmlFor={`${base}-inicio`}>A semana 1 começa em</label>
              <input type="date" required {...liga("inicio")} />
              <small>Para as linhas só com o dia da semana.</small>
            </div>
          </div>
        ) : (
          <div className={campo.campos}>
            <div className={campo.largo}>
              {lido.sessoes.length === 0 ? <p className={styles.vazioLinha}>Nenhuma sessão reconhecida. Cada linha precisa de um dia e do treino.</p> : (
                <ul className={styles.lidas}>
                  {lido.sessoes.map((s, i) => (
                    <li key={i}><b>{dataCurta(s.data)}</b><span>{TIPO[s.tipo]}</span><small>{s.descricao}</small>
                      <IconButton size="sm" aria-label={`Tirar ${dataCurta(s.data)}`} onClick={() => setLido({ ...lido, sessoes: lido.sessoes.filter((_, j) => j !== i) })}><Icon name="x" /></IconButton></li>
                  ))}
                </ul>
              )}
              {lido.ignoradas.length > 0 && (
                <div className={styles.ignoradas}><b>Não entendi {lido.ignoradas.length === 1 ? "esta linha" : `estas ${lido.ignoradas.length} linhas`}, e não vou salvar:</b>
                  <ul>{lido.ignoradas.map((l, i) => <li key={i}>{l}</li>)}</ul></div>
              )}
            </div>
            <div className={campo.campo}><label htmlFor={`${base}-nome`}>Nome do plano</label><input maxLength={120} {...liga("nome")} /></div>
            <div className={campo.campo}><label htmlFor={`${base}-prova_data`}>Dia da prova</label><input type="date" {...liga("prova_data")} /></div>
            {p.plano && (
              <div className={`${campo.campo} ${campo.largo}`}><label htmlFor={`${base}-modo`}>O que fazer com o plano atual</label>
                <select {...liga("modo")}>{MODOS.map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></div>
            )}
          </div>
        )}
        <footer>
          <p role="alert">{erro}</p>
          <Button onClick={lido ? () => setLido(null) : sair} disabled={ocupado}>{lido ? "Voltar ao texto" : "Cancelar"}</Button>
          <Button type="submit" variant="primary" loading={ocupado} disabled={lido?.sessoes.length === 0}>{lido ? `Salvar ${lido.sessoes.length}` : "Ler plano"}</Button>
        </footer>
      </form>
    </dialog>
  );
}

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../ui/index.js";
import { avisar, camposDoErro } from "../lib/log.js";
import { useGuardaDeSaida } from "../lib/useHashRoute.js";
import styles from "./Formulario.module.css";

/**
 * O formulário da Pat e do Papa-léguas, num <dialog>, descrito por uma lista de campos:
 *   {nome, rotulo, tipo, opcoes?, ajuda?, largo?, se?(valores), obrigatorio?}
 * tipo: texto (padrão) | area | numero | data | hora | url | escolha | marcas (várias) | lista (vírgulas) | sim
 *
 * `aoSalvar(valores)` faz a chamada; os `campos` do erro da API ficam marcados. `aoRecusar(erro)` pode
 * trocar a frase do rodapé.
 */
export function Formulario({ titulo, campos, inicial, aoSalvar, aoFechar, rotuloSalvar = "Salvar", extra, aoRecusar }) {
  const dialogo = useRef(null);
  const base = useId();
  const [valores, setValores] = useState(() => Object.fromEntries(campos.map((c) => [c.nome, paraTela(c, inicial?.[c.nome])])));
  const [sujo, setSujo] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [recusados, setRecusados] = useState([]);
  const [erro, setErro] = useState(null);
  useGuardaDeSaida(sujo && !salvando);

  useEffect(() => {
    const d = dialogo.current;
    const antes = document.activeElement;
    if (!d.open) d.showModal();
    return () => { d.close(); antes?.focus?.({ preventScroll: true }); };
  }, []);

  const mudar = (parcial) => { setSujo(true); setValores((v) => ({ ...v, ...parcial })); };
  const tentarFechar = () => {
    if (salvando || (sujo && !window.confirm("Descartar o que você preencheu?"))) return;
    aoFechar();
  };
  const visiveis = campos.filter((c) => !c.se || c.se(valores));

  async function enviar(e) {
    e.preventDefault();
    setSalvando(true);
    setErro(null);
    setRecusados([]);
    try {
      // Campo que saiu de vista vai vazio: a data de uma festa não fica presa num restaurante.
      await aoSalvar(Object.fromEntries(campos.map((c) => [c.nome, visiveis.includes(c) ? paraApi(c, valores[c.nome]) : vazio(c)])));
    } catch (err) {
      avisar("FORM_SALVAR_FALHOU", "a API não aceitou o formulário", camposDoErro(err));
      const nomes = err?.corpo?.campos ?? [];
      setRecusados(nomes);
      setErro(aoRecusar?.(err) ?? (nomes.length ? "Confira os campos marcados." : "Não foi possível salvar. Tente de novo."));
      setSalvando(false);
    }
  }

  return (
    <dialog ref={dialogo} className={styles.dialogo} aria-labelledby={`${base}-t`} onCancel={(e) => { e.preventDefault(); tentarFechar(); }}>
      <form className={styles.form} onSubmit={enviar}>
        <h2 id={`${base}-t`}>{titulo}</h2>
        <div className={styles.campos}>
          {visiveis.map((c) => (
            <Campo key={c.nome} campo={c} id={`${base}-${c.nome}`} valor={valores[c.nome]} recusado={recusados.includes(c.nome)}
              aoMudar={(v) => mudar({ [c.nome]: v, ...c.aoMudar?.(v) })} extra={extra?.(c.nome, valores, mudar)} />
          ))}
        </div>
        <footer>
          <p role="alert">{erro}</p>
          <Button onClick={tentarFechar} disabled={salvando}>Cancelar</Button>
          <Button type="submit" variant="primary" loading={salvando}>{rotuloSalvar}</Button>
        </footer>
      </form>
    </dialog>
  );
}

const vazio = (c) => (["marcas", "lista"].includes(c.tipo) ? [] : c.tipo === "sim" ? false : null);
function paraTela(c, v) {
  if (c.tipo === "lista") return (v ?? []).join(", ");
  if (c.tipo === "marcas") return v ?? [];
  if (c.tipo === "sim") return v ?? c.padrao ?? true;
  return v ?? c.padrao ?? "";
}
function paraApi(c, v) {
  if (c.tipo === "lista") return v.split(",").map((t) => t.trim()).filter(Boolean);
  if (c.tipo === "marcas" || c.tipo === "sim") return v;
  if (c.tipo === "numero") {
    const n = String(v).trim().replace(",", ".");
    // "abc" segue como texto para a API recusar e marcar o campo: NaN viraria null no JSON, em silêncio.
    return n === "" ? null : Number.isNaN(Number(n)) ? n : Number(n);
  }
  return String(v).trim() || null;
}

const TIPO_HTML = { data: "date", hora: "time", url: "url", numero: "text" };

function Campo({ campo: c, id, valor, recusado, aoMudar, extra }) {
  const comum = {
    id, required: c.obrigatorio, "aria-invalid": recusado || undefined, "aria-describedby": c.ajuda ? `${id}-a` : undefined,
    value: valor, onChange: (e) => aoMudar(e.target.value),
  };
  const classe = `${styles.campo} ${c.largo ? styles.largo : ""}`;
  if (c.tipo === "sim") {
    return (
      <label className={`${styles.sim} ${styles.largo}`}>
        <input type="checkbox" checked={valor} onChange={(e) => aoMudar(e.target.checked)} />{c.rotulo}
      </label>
    );
  }
  if (c.tipo === "marcas") {
    return (
      <fieldset className={`${styles.campo} ${styles.largo}`}>
        <legend>{c.rotulo}</legend>
        <div className={styles.marcas}>
          {c.opcoes.map(([v, r]) => (
            <label key={v}>
              <input type="checkbox" checked={valor.includes(v)}
                onChange={(e) => aoMudar(e.target.checked ? [...valor, v] : valor.filter((x) => x !== v))} />
              <span>{r}</span>
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  return (
    <div className={classe}>
      <label htmlFor={id}>{c.rotulo}</label>
      {c.tipo === "area" ? <textarea rows={3} maxLength={1000} {...comum} />
        : c.tipo === "escolha" ? (
          <select {...comum}>
            {!c.obrigatorio && <option value="">Não informado</option>}
            {c.opcoes.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
          </select>
        ) : <input type={TIPO_HTML[c.tipo] ?? "text"} inputMode={c.tipo === "numero" ? "decimal" : undefined} {...comum} />}
      {extra}
      {c.ajuda && <small id={`${id}-a`}>{c.ajuda}</small>}
    </div>
  );
}

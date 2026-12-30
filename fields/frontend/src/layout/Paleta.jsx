import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api.js";
import { IconeDoTipo } from "../entries/IconeDoTipo.jsx";
import { dataRelativa } from "../entries/datas.js";
import { avisar, camposDoErro } from "../lib/log.js";
import { filtrarComandos } from "../lib/paleta.js";
import { Dialogo, Icon, Tecla } from "../ui/index.js";
import styles from "./Paleta.module.css";

const ESPERA_MS = 200;
const MAX_NOTAS = 6;

/**
 * A busca de qualquer lugar (⌘K, "/", a lupa): notas e comandos na mesma lista, e o que foi escrito
 * também pode ir para a conversa com o Fields. ↑ ↓ escolhem, Enter abre, Esc fecha.
 *
 * comandos: [{id, rotulo, termos?, icone, tecla?, executar}] ; onNota(id) ; onPerguntar(texto).
 */
export function Paleta({ comandos, onNota, onPerguntar, onClose }) {
  const [busca, setBusca] = useState("");
  const [achado, setAchado] = useState({ termo: "", notas: [] });
  const [ativo, setAtivo] = useState(0);
  const listaRef = useRef(null);
  const listaId = useId();
  const termo = busca.trim();

  // Só a resposta do termo corrente pinta a lista. Falha: os comandos seguem valendo.
  useEffect(() => {
    if (!termo) return undefined;
    let vivo = true;
    const t = setTimeout(() => {
      api
        .getEntries({ search: termo })
        .then(({ entries }) => vivo && setAchado({ termo, notas: (entries ?? []).slice(0, MAX_NOTAS) }))
        .catch((e) => {
          if (!vivo) return;
          avisar("PALETA_BUSCA_FALHOU", "não deu para buscar as notas", camposDoErro(e));
          setAchado({ termo, notas: [], falhou: true });
        });
    }, ESPERA_MS);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [termo]);

  const buscando = Boolean(termo) && achado.termo !== termo;
  const notas = termo ? achado.notas : [];
  const itens = [
    ...filtrarComandos(comandos, termo),
    ...notas.map((n) => ({
      id: `nota-${n.id}`,
      rotulo: n.title || "Sem título",
      tipo: n.type,
      detalhe: dataRelativa(n.date),
      executar: () => onNota(n.id),
    })),
    ...(termo
      ? [{ id: "perguntar", rotulo: `Perguntar ao Fields: “${termo}”`, icone: "message", executar: () => onPerguntar(termo) }]
      : []),
  ];
  const escolhido = Math.min(ativo, itens.length - 1);

  useEffect(() => {
    listaRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [escolhido]);

  // Fecha antes de agir: o foco volta ao lugar, e a guarda de saída pode abrir o diálogo dela.
  function executar(item) {
    if (!item) return;
    onClose();
    item.executar();
  }

  function aoTeclar(e) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const passo = e.key === "ArrowDown" ? 1 : -1;
      setAtivo((escolhido + passo + itens.length) % itens.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      executar(itens[escolhido]);
    }
  }

  return (
    <Dialogo label="Buscar" onClose={onClose}>
      <div className={styles.campo}>
        <Icon name="search" className={styles.lupa} />
        <input
          autoFocus
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listaId}
          aria-activedescendant={itens[escolhido] ? `${listaId}-${itens[escolhido].id}` : undefined}
          aria-autocomplete="list"
          aria-label="Buscar notas e comandos"
          placeholder="Buscar ou perguntar…"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          className={styles.texto}
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setAtivo(0);
          }}
          onKeyDown={aoTeclar}
        />
        <button type="button" className={styles.fechar} onClick={onClose}>
          Fechar
        </button>
      </div>
      <ul ref={listaRef} id={listaId} role="listbox" aria-label="Resultados" className={styles.lista}>
        {itens.map((item, i) => (
          <li
            key={item.id}
            id={`${listaId}-${item.id}`}
            role="option"
            aria-selected={i === escolhido}
            className={styles.item}
            onPointerMove={() => i !== escolhido && setAtivo(i)}
            onClick={() => executar(item)}
          >
            <span className={styles.icone}>
              {item.tipo ? <IconeDoTipo tipo={item.tipo} size={16} /> : <Icon name={item.icone} />}
            </span>
            <span className={styles.rotulo}>{item.rotulo}</span>
            {item.detalhe && <span className={styles.detalhe}>{item.detalhe}</span>}
            {item.tecla && <Tecla>{item.tecla}</Tecla>}
          </li>
        ))}
      </ul>
      <p className={styles.estado} role="status">
        {buscando
          ? "Buscando notas…"
          : termo && achado.falhou
            ? "Não consegui buscar as notas."
            : termo && notas.length === 0
              ? "Nenhuma nota com esse texto."
              : ""}
      </p>
    </Dialogo>
  );
}

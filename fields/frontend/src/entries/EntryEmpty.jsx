import { useId } from "react";
import { Icon, Tecla } from "../ui/index.js";
import { useOntologia } from "../lib/ontologia.js";
import { DICAS_DE_PREFIXO } from "../lib/parseInput.js";
import { Ceu } from "../theme/Ceu.jsx";
import css from "./EntryEmpty.module.css";

// O painel de #/notas sem entrada aberta (desktop). No celular, #/notas é a própria lista.
// A caixa de captura mora logo abaixo (InputBar, da casca): as dicas ensinam a gramática dela, e o
// tipo de cada prefixo sai da ontologia — a mesma palavra do filtro e do badge.
export function EntryEmpty() {
  const { rotulo } = useOntologia();
  const tituloId = useId();
  return (
    <section className={css.vazio} aria-labelledby={tituloId}>
      <Ceu />
      <h1 id={tituloId} className={css.titulo}>
        O que você quer guardar?
      </h1>
      <p className={css.descricao}>Escreva na caixa abaixo. A primeira palavra escolhe o tipo:</p>
      <ul className={css.dicas}>
        {DICAS_DE_PREFIXO.map(({ prefixo, tipo }) => (
          <li key={prefixo} className={css.dica}>
            <code className={css.prefixo}>{prefixo}</code>
            <span className={css.tipo}>
              <Icon name="chevron-right" size={12} />
              {rotulo("tipo_entrada", tipo)}
            </span>
          </li>
        ))}
      </ul>
      <p className={css.teclas}>
        <Tecla>N</Tecla> nova nota <Tecla>/</Tecla> buscar <Tecla>?</Tecla> atalhos
      </p>
    </section>
  );
}

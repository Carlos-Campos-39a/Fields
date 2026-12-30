import { useEffect, useRef } from "react";
import styles from "./Dialogo.module.css";
import { cx, focarSemRolar } from "./util.js";

/**
 * Janela modal leve sobre o <dialog> nativo (Tab contido, fundo inerte), para o que se abre e se
 * larga: a paleta e a ajuda. Escape e clique no fundo chamam `onClose`; ao fechar, o foco volta para
 * quem o tinha. Monte só quando aberta. O foco inicial é do navegador (`autoFocus` no filho).
 */
export function Dialogo({ label, onClose, className, children }) {
  const ref = useRef(null);
  const fechar = useRef(onClose);
  fechar.current = onClose;
  const pressionouNoFundo = useRef(false);

  useEffect(() => {
    const dialogo = ref.current;
    const anterior = document.activeElement;
    if (!dialogo.open) dialogo.showModal();
    const aoCancelar = (e) => {
      e.preventDefault(); // quem fecha é o pai
      fechar.current();
    };
    dialogo.addEventListener("cancel", aoCancelar);
    return () => {
      dialogo.removeEventListener("cancel", aoCancelar);
      dialogo.close();
      focarSemRolar(anterior);
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={cx(styles.dialogo, className)}
      onPointerDown={(e) => {
        pressionouNoFundo.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressionouNoFundo.current && e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </dialog>
  );
}

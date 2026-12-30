import styles from "./Tecla.module.css";
import { cx } from "./util.js";

/** Uma tecla (ou combinação) como dica: <Tecla>⌘K</Tecla>. */
export function Tecla({ children, className, ...rest }) {
  return (
    <kbd className={cx(styles.tecla, className)} {...rest}>
      {children}
    </kbd>
  );
}

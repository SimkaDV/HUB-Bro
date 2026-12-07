import { useEffect, useRef } from "react";
import styles from "./ConfirmPopover.module.css";

// «Вы уверены?» перед необратимым действием — как на складе (DeliveryLineCard). Родитель — position: relative.

type Props = { text: string; yes?: string; onYes: () => void; onNo: () => void };

export function ConfirmPopover({ text, yes = "Да", onYes, onNo }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onNo();
    const onDown = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && onNo();
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [onNo]);

  return (
    <div ref={ref} className={styles.popover} role="alertdialog" aria-label="Вы уверены?">
      <p>{text}</p>
      <div className={styles.actions}>
        <button type="button" className={styles.yes} onClick={onYes}>
          {yes}
        </button>
        <button type="button" className={styles.no} autoFocus onClick={onNo}>
          Нет
        </button>
      </div>
    </div>
  );
}

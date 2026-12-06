import { useRef } from "react";
import type { Period, PeriodKind } from "@/shared/analytics";
import styles from "./PeriodNav.module.css";

type Props = {
  kind: Exclude<PeriodKind, "custom">;
  /** Выбранный период целиком (не обрезанный по сегодня). */
  period: Period;
  label: string;
  /** Можно ли вперёд: следующий период ещё не начался — нельзя. */
  canNext: boolean;
  /** Выбранный период — текущий (содержит сегодня). */
  isCurrent: boolean;
  onShift: (dir: -1 | 1) => void;
  /** Выбрали день в календаре (или месяц — тогда его 1-е число). */
  onPick: (day: string) => void;
  onNow: () => void;
};

/** Стрелки ‹ ›, подпись периода (клик — календарь) и «Сейчас». */
export function PeriodNav({ kind, period, label, canNext, isCurrent, onShift, onPick, onNow }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const month = kind === "month";

  const openPicker = () => {
    const el = picker.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
    }
  };

  return (
    <div className={styles.nav}>
      <button type="button" className={styles.arrow} onClick={() => onShift(-1)} aria-label="Предыдущий период">
        ‹
      </button>
      <span className={styles.pick}>
        <button type="button" className={styles.label} onClick={openPicker} title="Выбрать в календаре">
          {label}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M3 10h18M8 3v4M16 3v4" />
          </svg>
        </button>
        <input
          ref={picker}
          className={styles.input}
          type={month ? "month" : "date"}
          tabIndex={-1}
          aria-hidden="true"
          value={month ? period.from.slice(0, 7) : period.from}
          onChange={(e) => e.target.value && onPick(month ? `${e.target.value}-01` : e.target.value)}
        />
      </span>
      <button type="button" className={styles.arrow} onClick={() => onShift(1)} disabled={!canNext} aria-label="Следующий период">
        ›
      </button>
      {!isCurrent && (
        <button type="button" className={styles.now} onClick={onNow}>
          Сейчас
        </button>
      )}
    </div>
  );
}

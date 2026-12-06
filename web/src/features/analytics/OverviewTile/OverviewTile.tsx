import type { ReactNode } from "react";
import { MiniChart, type Bar } from "../MiniChart/MiniChart";
import styles from "./OverviewTile.module.css";

/** Изменение к прошлому периоду. `good` — рост это хорошо (выручка) или плохо (расходы). */
export type Delta = { text: string; dir: "up" | "down" | "flat"; good: boolean } | null;

type Props = {
  label: string;
  /** Большое число. `null` — «нет данных». */
  value: ReactNode | null;
  /** Мелко рядом с числом: маржа, % выкупа. */
  aside?: ReactNode;
  delta?: Delta;
  /** Подпись «сейчас» вместо сравнения — у снимков. */
  snapshot?: boolean;
  /** Мелкие строки под числом. */
  detail?: ReactNode;
  preliminary?: boolean;
  /** Свой переключатель внутри плитки (клик по нему не открывает вкладку). */
  extra?: ReactNode;
  chart?: { bars: Bar[]; format: (v: number) => string; calendar?: { offset: number } };
  onOpen: () => void;
  /** Куда ведёт клик — для подсказки. */
  opens: string;
};

/** Плитка «Обзора»: название, большое число, % к прошлому периоду, мини-график. Клик — в свою вкладку. */
export function OverviewTile({ label, value, aside, delta, snapshot, detail, preliminary, extra, chart, onOpen, opens }: Props) {
  const tone = !delta || delta.dir === "flat" ? styles.flat : delta.good ? styles.good : styles.bad;
  const arrow = !delta ? "" : delta.dir === "up" ? "▲" : delta.dir === "down" ? "▼" : "";
  return (
    <div
      className={styles.tile}
      role="button"
      tabIndex={0}
      title={`Открыть «${opens}»`}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <div className={styles.head}>
        <span className={styles.label}>{label}</span>
        {snapshot ? (
          <span className={styles.flat}>сейчас</span>
        ) : (
          delta !== undefined && (
            <span className={`${styles.delta} ${tone}`}>
              {delta ? (
                <>
                  {arrow && <span aria-hidden="true">{arrow} </span>}
                  {delta.text}
                </>
              ) : (
                "—"
              )}
            </span>
          )
        )}
      </div>
      <div className={styles.valueRow}>
        {value === null ? <span className={styles.noData}>нет данных</span> : <span className={styles.value}>{value}</span>}
        {aside && value !== null && <span className={styles.aside}>{aside}</span>}
      </div>
      {extra && (
        <div className={styles.extra} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          {extra}
        </div>
      )}
      {preliminary && <span className={styles.preliminary}>предварительно</span>}
      {detail && <div className={styles.detail}>{detail}</div>}
      {chart && <MiniChart {...chart} />}
    </div>
  );
}

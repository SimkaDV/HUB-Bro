import { useState } from "react";
import styles from "./MiniChart.module.css";

export type Bar = {
  value: number;
  /** Дата или час — во всплывашке. */
  label: string;
  /** Шаг закончился. Нет — столбик светлее. */
  done: boolean;
  /** Шаг ещё не начался — только подложка. */
  future?: boolean;
};

type Props = {
  bars: Bar[];
  format: (v: number) => string;
  /** Календарь: квадратики по дням, яркость = значение. `offset` — пустых клеток перед первым днём (пн = 0). */
  calendar?: { offset: number };
};

/** Мини-график плитки: столбики на серых подложках или календарь квадратиков. Наведение — число и дата. */
export function MiniChart({ bars, format, calendar }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0, ...bars.map((b) => Math.abs(b.value)));
  const share = (v: number) => (max ? Math.abs(v) / max : 0);
  const tip = hover != null ? bars[hover] : null;

  const cell = (b: Bar, i: number) => {
    const cls = [styles.fill, b.done ? "" : styles.soft, b.value < 0 ? styles.negative : ""].join(" ");
    return (
      <div
        key={i}
        className={[calendar ? styles.square : styles.bar, b.future ? styles.future : ""].join(" ")}
        onPointerEnter={() => setHover(i)}
        onPointerLeave={() => setHover((h) => (h === i ? null : h))}
        aria-label={`${b.label}: ${b.future ? "ещё не наступило" : format(b.value)}`}
        role="img"
      >
        {!b.future && b.value !== 0 &&
          (calendar ? (
            <span className={cls} style={{ opacity: 0.25 + 0.75 * share(b.value) }} />
          ) : (
            <span className={cls} style={{ height: `${Math.max(4, share(b.value) * 100)}%` }} />
          ))}
      </div>
    );
  };

  return (
    <div className={styles.wrap}>
      <div className={styles.tip} aria-hidden={!tip}>
        {tip ? (
          <>
            <b>{tip.future ? "—" : format(tip.value)}</b> · {tip.label}
            {!tip.done && !tip.future && " · идёт"}
          </>
        ) : (
          " "
        )}
      </div>
      {calendar ? (
        <div className={styles.calendar}>
          {Array.from({ length: calendar.offset }, (_, i) => (
            <span key={`e${i}`} />
          ))}
          {bars.map(cell)}
        </div>
      ) : (
        <div className={styles.bars} style={{ gridTemplateColumns: `repeat(${bars.length}, 1fr)` }}>
          {bars.map(cell)}
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import styles from "./StackedBars.module.css";

export type StackBar = {
  label: string;
  /** Куски столбика снизу вверх (слева направо в горизонтальном виде). */
  parts: { key: string; label: string; value: number; color: string }[];
  /** Шаг ещё идёт — светлее. */
  done: boolean;
  future?: boolean;
};

type Props = { bars: StackBar[]; format: (v: number) => string };

/** Узкий экран — горизонтальные полоски, широкий — вертикальные столбики. */
function useNarrow(query = "(max-width: 640px)") {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return narrow;
}

/** Столбики с разбивкой по категориям. Наведение (или тап) — сумма шага и его состав над графиком. */
export function StackedBars({ bars, format }: Props) {
  const narrow = useNarrow();
  const [hover, setHover] = useState<number | null>(null);
  const totals = bars.map((b) => b.parts.reduce((n, p) => n + p.value, 0));
  const max = Math.max(0, ...totals);
  const tip = hover != null ? bars[hover] : null;

  const parts = (b: StackBar) =>
    b.parts
      .filter((p) => p.value > 0)
      .map((p) => (
        <span
          key={p.key}
          className={styles.part}
          style={{ background: p.color, flexGrow: p.value, flexBasis: 0 }}
          title={`${p.label}: ${format(p.value)}`}
        />
      ));

  return (
    <div className={styles.wrap}>
      <div className={styles.tip} aria-live="polite">
        {tip ? (
          <>
            <b>{format(totals[hover!])}</b> · {tip.label}
            {!tip.done && !tip.future && " · идёт"}
            <span className={styles.tipParts}>
              {tip.parts
                .filter((p) => p.value > 0)
                .sort((a, b) => b.value - a.value)
                .slice(0, 4)
                .map((p) => (
                  <span key={p.key}>
                    <i style={{ background: p.color }} /> {p.label} {format(p.value)}
                  </span>
                ))}
            </span>
          </>
        ) : (
          <span className={styles.hint}>{narrow ? "Нажми на полоску — покажу состав" : "Наведи на столбик — покажу состав"}</span>
        )}
      </div>
      <div className={narrow ? styles.rows : styles.cols} style={narrow ? undefined : { gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>
        {bars.map((b, i) => {
          const share = max ? totals[i] / max : 0;
          const size = `${totals[i] > 0 ? Math.max(3, share * 100) : 0}%`;
          return (
            <button
              type="button"
              key={i}
              className={[styles.item, hover === i ? styles.active : ""].join(" ")}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover((h) => (h === i ? null : h))}
              onClick={() => setHover((h) => (h === i ? null : i))}
              aria-label={`${b.label}: ${b.future ? "ещё не наступило" : format(totals[i])}`}
            >
              {narrow && <span className={styles.rowLabel}>{b.label}</span>}
              <span className={[styles.track, b.future ? styles.future : ""].join(" ")}>
                <span className={[styles.stack, b.done ? "" : styles.soft].join(" ")} style={narrow ? { width: size } : { height: size }}>
                  {parts(b)}
                </span>
              </span>
              {narrow ? (
                <span className={styles.rowValue}>{b.future ? "—" : format(totals[i])}</span>
              ) : (
                <span className={styles.colLabel}>{b.label}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

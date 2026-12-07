import { useState } from "react";
import styles from "./DonutChart.module.css";

export type Slice = { key: string; label: string; value: number; color: string };

type Props = {
  slices: Slice[];
  /** Число в центре. */
  total: string;
  caption: string;
  format: (v: number) => string;
  /** Доля, меньше которой куски сливаются в один серый «мелкие». */
  minShare?: number;
};

const R = 70;
const STROKE = 26;
const C = 2 * Math.PI * R;

/** Кольцо долей. Мелкие куски сливаются; наведение — название, сумма и % в центре. */
export function DonutChart({ slices, total, caption, format, minShare = 0.02 }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const sum = slices.reduce((n, s) => n + Math.max(0, s.value), 0);
  const big = slices.filter((s) => s.value > 0 && s.value / sum >= minShare);
  const small = slices.filter((s) => s.value > 0 && s.value / sum < minShare);
  const list: Slice[] = small.length > 1
    ? [...big, { key: "small", label: small.map((s) => s.label).join(", "), value: small.reduce((n, s) => n + s.value, 0), color: "var(--chart-track)" }]
    : [...big, ...small];

  let offset = 0;
  const tip = list.find((s) => s.key === hover);

  return (
    <div className={styles.wrap}>
      <svg viewBox="0 0 180 180" className={styles.svg} role="img" aria-label={`${caption}: ${total}`}>
        <circle cx="90" cy="90" r={R} fill="none" stroke="var(--chart-track)" strokeWidth={STROKE} />
        {sum > 0 &&
          list.map((s) => {
            const len = (s.value / sum) * C;
            const el = (
              <circle
                key={s.key}
                cx="90"
                cy="90"
                r={R}
                fill="none"
                stroke={s.color}
                strokeWidth={hover === s.key ? STROKE + 6 : STROKE}
                strokeDasharray={`${Math.max(0, len - 1.5)} ${C}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 90 90)"
                className={styles.slice}
                onPointerEnter={() => setHover(s.key)}
                onPointerLeave={() => setHover((h) => (h === s.key ? null : h))}
              >
                <title>{`${s.label}: ${format(s.value)}`}</title>
              </circle>
            );
            offset += len;
            return el;
          })}
      </svg>
      <div className={styles.center} aria-hidden="true">
        {tip ? (
          <>
            <span className={styles.centerLabel}>{tip.label}</span>
            <b className={styles.centerValue}>{format(tip.value)}</b>
            <span className={styles.centerLabel}>{Math.round((tip.value / sum) * 100)}%</span>
          </>
        ) : (
          <>
            <span className={styles.centerLabel}>{caption}</span>
            <b className={styles.centerValue}>{total}</b>
          </>
        )}
      </div>
    </div>
  );
}

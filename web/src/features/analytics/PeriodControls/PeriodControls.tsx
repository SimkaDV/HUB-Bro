import type { ReactNode } from "react";
import {
  addDays,
  comparePeriods,
  currentPeriod,
  inPeriod,
  shiftPeriod,
  today,
  type Day,
  type Period,
  type PeriodKind,
} from "@/shared/analytics";
import { FilterChip, Input } from "@/shared/ui";
import { PeriodNav } from "../PeriodNav/PeriodNav";
import { bucketLabel, dayLabel, rangeLabel } from "../format";
import styles from "./PeriodControls.module.css";

// Выбор периода — общий для вкладок «Аналитики»: день / неделя / месяц / свой, стрелки, календарь, «сравниваем с».
// Описание — docs/ANALYTICS.md, раздел 8 («Обзор»).

const KINDS: { id: PeriodKind; label: string }[] = [
  { id: "day", label: "День" },
  { id: "week", label: "Неделя" },
  { id: "month", label: "Месяц" },
  { id: "custom", label: "Свой" },
];

/** Выбор периода живёт на странице раздела — переживает переход во вкладку и обратно. */
export type AnalyticsPeriod = {
  kind: PeriodKind;
  /** День внутри выбранного дня / недели / месяца — стрелки и календарь двигают его. */
  anchor: Day;
  monthView: "weeks" | "calendar";
  custom: Period;
  /** Расходы с закупками (по умолчанию) или без — одно на «Обзор» и «Расходы». */
  withPurchases: boolean;
};

export const initialAnalyticsPeriod = (): AnalyticsPeriod => ({
  kind: "week",
  anchor: today(),
  monthView: "weeks",
  custom: { from: addDays(today(), -13), to: today() },
  withPurchases: true,
});

export type PeriodChange = (update: (s: AnalyticsPeriod) => AnalyticsPeriod) => void;

/** Выбранный период, отрезок до сегодня, с чем сравниваем и подписи. */
export function resolvePeriod(state: AnalyticsPeriod, on: Day) {
  const { kind, anchor, custom } = state;
  const period = kind === "custom" ? custom : currentPeriod(kind, anchor);
  const { current, previous } = comparePeriods(kind, period, on);
  const periodText = kind === "day" ? dayLabel(period.from) : kind === "month" ? bucketLabel(period, "month") : rangeLabel(period);
  const compareText = kind === "day" ? dayLabel(previous.from) : rangeLabel(previous);
  return { period, current, previous, periodText, compareText };
}

type Props = {
  state: AnalyticsPeriod;
  onChange: PeriodChange;
  /** Переключатель «По неделям / Календарь» у месяца (только «Обзор»). */
  monthView?: boolean;
  /** Справа в первой строке — например, кнопка «+ Расход». */
  actions?: ReactNode;
};

export function PeriodControls({ state, onChange, monthView, actions }: Props) {
  const on = today();
  const { kind, custom } = state;
  const { period, current, periodText, compareText } = resolvePeriod(state, on);
  const calendar = kind === "month" && state.monthView === "calendar";
  const setKind = (k: PeriodKind) => onChange((s) => ({ ...s, kind: k }));
  const setMonthView = (v: AnalyticsPeriod["monthView"]) => onChange((s) => ({ ...s, monthView: v }));
  const setAnchor = (d: Day) => onChange((s) => ({ ...s, anchor: d > on ? on : d }));
  const setCustom = (f: (c: Period) => Period) => onChange((s) => ({ ...s, custom: f(s.custom) }));

  return (
    <>
      <div className={styles.controls}>
        <div className={styles.chips} role="group" aria-label="Период">
          {KINDS.map((k) => (
            <FilterChip key={k.id} label={k.label} selected={kind === k.id} onClick={() => setKind(k.id)} />
          ))}
        </div>
        {monthView && kind === "month" && (
          <div className={styles.chips} role="group" aria-label="Вид графиков">
            <FilterChip label="По неделям" selected={!calendar} onClick={() => setMonthView("weeks")} />
            <FilterChip label="Календарь" selected={calendar} onClick={() => setMonthView("calendar")} />
          </div>
        )}
        {kind === "custom" && (
          <div className={styles.dates}>
            <Input
              type="date"
              aria-label="С"
              value={custom.from}
              max={custom.to}
              onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))}
            />
            <span aria-hidden="true">—</span>
            <Input
              type="date"
              aria-label="По"
              value={custom.to}
              min={custom.from}
              onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))}
            />
          </div>
        )}
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
      <div className={styles.navRow}>
        {kind !== "custom" && (
          <PeriodNav
            kind={kind}
            period={period}
            label={periodText}
            canNext={shiftPeriod(kind, period, 1).from <= on}
            isCurrent={inPeriod(on, period)}
            onShift={(dir) => setAnchor(shiftPeriod(kind, period, dir).from)}
            onPick={setAnchor}
            onNow={() => setAnchor(on)}
          />
        )}
        <p className={styles.compare}>
          {kind === "custom" && `${periodText} · `}
          {current.to < period.to && `по ${dayLabel(current.to)} · `}сравниваем с {compareText}
        </p>
      </div>
    </>
  );
}

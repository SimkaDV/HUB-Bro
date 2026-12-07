import { useMemo } from "react";
import {
  addDays,
  autoStep,
  buckets,
  buyoutsByHour,
  change,
  comparePeriods,
  currentPeriod,
  economics,
  inPeriod,
  shiftPeriod,
  moneyOnTheWay,
  ordersByHour,
  overviewTotals,
  parseDay,
  stockOnHand,
  stockTotals,
  today,
  useAdStats,
  useAnalyticsSettings,
  useExpenses,
  type Day,
  type OverviewInput,
  type OverviewTotals,
  type Period,
  type PeriodKind,
  type Step,
} from "@/shared/analytics";
import { useListings } from "@/shared/listings";
import { useOrders } from "@/shared/orders";
import { useStock } from "@/shared/stock";
import { FilterChip, Input } from "@/shared/ui";
import type { Bar } from "../MiniChart/MiniChart";
import { OverviewTile, type Delta } from "../OverviewTile/OverviewTile";
import { PeriodNav } from "../PeriodNav/PeriodNav";
import { bucketLabel, count, dayLabel, hourLabel, money, percent, plural, rangeLabel } from "../format";
import { tabLabel, type TabId } from "../tabs";
import styles from "./Overview.module.css";

// Экран «Обзор» — docs/ANALYTICS.md, раздел 8. Все цифры — из shared/analytics, здесь только раскладка.

const KINDS: { id: PeriodKind; label: string }[] = [
  { id: "day", label: "День" },
  { id: "week", label: "Неделя" },
  { id: "month", label: "Месяц" },
  { id: "custom", label: "Свой" },
];

/** % к прошлому периоду. `upIsGood`: рост выручки — хорошо, рост расходов — плохо. */
function delta(cur: number, prev: number, upIsGood: boolean): Delta {
  const c = change(cur, prev);
  if (c === null) return null;
  const pct = Math.round(c * 100);
  if (pct === 0) return { text: "0%", dir: "flat", good: true };
  return { text: `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`, dir: pct > 0 ? "up" : "down", good: pct > 0 === upIsGood };
}

/** % выкупа сравниваем в процентных пунктах. */
function deltaPp(cur: number | null, prev: number | null): Delta {
  if (cur === null || prev === null) return null;
  const pp = Math.round((cur - prev) * 100);
  if (pp === 0) return { text: "0 п.п.", dir: "flat", good: true };
  return { text: `${pp > 0 ? "+" : "−"}${Math.abs(pp)} п.п.`, dir: pp > 0 ? "up" : "down", good: pp > 0 };
}

/** Выбор периода живёт на странице раздела — переживает переход во вкладку и обратно. */
export type OverviewPeriod = {
  kind: PeriodKind;
  /** День внутри выбранного дня / недели / месяца — стрелки и календарь двигают его. */
  anchor: Day;
  monthView: "weeks" | "calendar";
  custom: Period;
  /** Плитка «Расходы» с закупками (по умолчанию) или без. */
  withPurchases: boolean;
};

export const initialOverviewPeriod = (): OverviewPeriod => ({
  kind: "week",
  anchor: today(),
  monthView: "weeks",
  custom: { from: addDays(today(), -13), to: today() },
  withPurchases: true,
});

type Props = {
  onOpen: (tab: TabId) => void;
  state: OverviewPeriod;
  onChange: (update: (s: OverviewPeriod) => OverviewPeriod) => void;
};

export function Overview({ onOpen, state, onChange }: Props) {
  const orders = useOrders();
  const { models } = useStock();
  const { listings } = useListings();
  const { ads } = useAdStats();
  const expenses = useExpenses();
  const settings = useAnalyticsSettings();

  const on = today();
  const { kind, anchor, monthView, custom, withPurchases } = state;
  const setKind = (k: PeriodKind) => onChange((s) => ({ ...s, kind: k }));
  const setMonthView = (v: OverviewPeriod["monthView"]) => onChange((s) => ({ ...s, monthView: v }));
  const setAnchor = (d: Day) => onChange((s) => ({ ...s, anchor: d > on ? on : d }));
  const setWithPurchases = (v: boolean) => onChange((s) => ({ ...s, withPurchases: v }));
  const setCustom = (f: (c: Period) => Period) => onChange((s) => ({ ...s, custom: f(s.custom) }));

  const input: OverviewInput = useMemo(
    () => ({ orders, models, listings, ads, settings, expenses }),
    [orders, models, listings, ads, settings, expenses],
  );
  const eco = useMemo(() => economics(input), [input]);

  const period = kind === "custom" ? custom : currentPeriod(kind, anchor);
  const { current, previous } = comparePeriods(kind, period, on);
  const cur = overviewTotals(input, eco, current, on);
  const prev = overviewTotals(input, eco, previous, on);

  // Столбики: неделя — дни, месяц — недели или календарь дней, свой — шаг сам, день — по часам (только заказы и выкупы).
  const calendar = kind === "month" && monthView === "calendar";
  const step: Step = kind === "month" ? (calendar ? "day" : "week") : kind === "custom" ? autoStep(period) : "day";
  const perBucket = useMemo(
    () =>
      kind === "day"
        ? []
        : buckets(period, step).map((b) => ({ b, t: overviewTotals(input, eco, b, on), done: b.to < on, future: b.from > on })),
    [kind, period.from, period.to, step, input, eco, on],
  );
  const bars = (pick: (t: OverviewTotals) => number): Bar[] =>
    perBucket.map(({ b, t, done, future }) => ({ value: future ? 0 : pick(t), label: bucketLabel(b, step), done, future }));
  const calendarOffset = calendar ? { offset: (parseDay(period.from).getDay() + 6) % 7 } : undefined;
  const chart = (pick: (t: OverviewTotals) => number, format: (v: number) => string) =>
    kind === "day" ? undefined : { bars: bars(pick), format, calendar: calendarOffset };

  const hourBars = (values: number[]): Bar[] => {
    const isToday = period.from === on;
    const now = new Date().getHours();
    return values.map((value, h) => ({
      value,
      label: `${hourLabel(h)}, ${dayLabel(period.from)}`,
      done: !isToday || h < now,
      future: isToday && h > now,
    }));
  };
  const countChart = (pick: (t: OverviewTotals) => number, hourly: () => number[]) =>
    kind === "day" ? { bars: hourBars(hourly()), format: count } : chart(pick, count);

  // Расходы на плитке: ручные, постоянные, брак и списания + закупки (по умолчанию). Реклама — своя плитка, комиссия — в прибыли пары.
  const spend = (t: OverviewTotals) => t.overhead + (withPurchases ? t.purchases : 0);
  const hasSpend = (t: OverviewTotals) => t.hasOverhead || (withPurchases && t.hasPurchases);

  const stock = stockOnHand(models);
  const stockSum = stockTotals(stock);
  const onTheWay = moneyOnTheWay(orders);
  const rateDelta = deltaPp(cur.rate, prev.rate);
  const open = (tab: TabId) => ({ onOpen: () => onOpen(tab), opens: tabLabel(tab) });

  const periodText = kind === "day" ? dayLabel(period.from) : kind === "month" ? bucketLabel(period, "month") : rangeLabel(period);
  const compareText = kind === "day" ? dayLabel(previous.from) : rangeLabel(previous);

  return (
    <>
      <div className={styles.controls}>
        <div className={styles.chips} role="group" aria-label="Период">
          {KINDS.map((k) => (
            <FilterChip key={k.id} label={k.label} selected={kind === k.id} onClick={() => setKind(k.id)} />
          ))}
        </div>
        {kind === "month" && (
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

      <div className={styles.grid}>
        <OverviewTile
          label="Выручка"
          value={money(cur.revenue)}
          delta={delta(cur.revenue, prev.revenue, true)}
          detail={cur.revenueNoPrice > 0 && <span>{plural(cur.revenueNoPrice, ["выкуп", "выкупа", "выкупов"])} без цены — не вошли</span>}
          chart={chart((t) => t.revenue, money)}
          {...open("income")}
        />
        <OverviewTile
          label="Чистая прибыль"
          value={money(cur.net)}
          aside={cur.margin !== null && `маржа ${percent(cur.margin)}`}
          delta={delta(cur.net, prev.net, true)}
          preliminary={cur.preliminary}
          detail={
            (!cur.hasAds || cur.profitSkipped > 0 || cur.costApprox) && (
              <>
                {!cur.hasAds && <span>реклама не загружена — не вычтена</span>}
                {cur.profitSkipped > 0 && <span>{plural(cur.profitSkipped, ["выкуп", "выкупа", "выкупов"])} без цены или себестоимости</span>}
                {cur.costApprox && <span>себестоимость частью примерная</span>}
              </>
            )
          }
          chart={chart((t) => t.net, money)}
          {...open("income")}
        />
        <OverviewTile
          label="Расходы"
          value={hasSpend(cur) ? money(spend(cur)) : null}
          delta={hasSpend(cur) ? delta(spend(cur), spend(prev), false) : undefined}
          extra={
            <span className={styles.switch} role="group" aria-label="Закупки в расходах">
              <button type="button" aria-pressed={withPurchases} onClick={() => setWithPurchases(true)}>
                с закупками
              </button>
              <button type="button" aria-pressed={!withPurchases} onClick={() => setWithPurchases(false)}>
                без
              </button>
            </span>
          }
          detail={
            <span>
              {!hasSpend(cur)
                ? "расходов за период нет"
                : withPurchases && cur.hasPurchases
                  ? `закупки ${money(cur.purchases)} · остальное ${money(cur.overhead)}`
                  : cur.writeoffs > 0
                    ? `из них брак и списания ${money(cur.writeoffs)}`
                    : "ручные и постоянные"}
            </span>
          }
          chart={hasSpend(cur) ? chart(spend, money) : undefined}
          {...open("expenses")}
        />
        <OverviewTile
          label="Реклама"
          value={cur.hasAds ? money(cur.ads) : null}
          delta={cur.hasAds ? delta(cur.ads, prev.ads, false) : undefined}
          detail={
            <span>
              {!cur.hasAds ? "траты Авито ещё не загружены" : cur.orders > 0 ? `на заказ ${money(cur.ads / cur.orders)}` : "заказов нет"}
            </span>
          }
          chart={cur.hasAds ? chart((t) => t.ads, money) : undefined}
          {...open("expenses")}
        />
        <OverviewTile
          label="Заказы"
          value={count(cur.orders)}
          delta={delta(cur.orders, prev.orders, true)}
          detail={cur.cancelled > 0 && <span>ещё отменено: {count(cur.cancelled)}</span>}
          chart={countChart((t) => t.orders, () => ordersByHour(orders, period.from))}
          {...open("demand")}
        />
        <OverviewTile
          label="Выкупы"
          value={count(cur.buyouts)}
          aside={cur.rate !== null && `${percent(cur.rate)} выкупа`}
          delta={delta(cur.buyouts, prev.buyouts, true)}
          preliminary={cur.rateOpen > 0}
          detail={
            cur.rate !== null && (
              <span>
                % выкупа по дате заказа
                {rateDelta && (
                  <>
                    {" · "}
                    <span className={rateDelta.dir === "flat" ? undefined : rateDelta.good ? styles.good : styles.bad}>{rateDelta.text}</span>
                  </>
                )}
                {cur.rateOpen > 0 && ` · ещё не закрыто: ${count(cur.rateOpen)}`}
              </span>
            )
          }
          chart={countChart((t) => t.buyouts, () => buyoutsByHour(orders, period.from))}
          {...open("demand")}
        />
        <OverviewTile
          label="Деньги в пути"
          value={money(onTheWay.sum)}
          snapshot
          detail={
            <>
              <span>{plural(onTheWay.travelling, ["товар едет", "товара едут", "товаров едут"])}</span>
              <span>{plural(onTheWay.atPickup, ["товар", "товара", "товаров"])} на пункте выдачи</span>
              {onTheWay.noPrice > 0 && <span>без цены: {count(onTheWay.noPrice)} — сумма неполная</span>}
            </>
          }
          {...open("income")}
        />
        <OverviewTile
          label="Товар на руках"
          value={`${count(stockSum.qty)} шт`}
          aside={stockSum.qty > 0 && money(stockSum.value)}
          snapshot
          detail={
            stock.length === 0 ? (
              <span>на полке пусто</span>
            ) : (
              <>
                {stock.slice(0, 3).map((m) => (
                  <span key={m.model} className={styles.stockRow}>
                    <span className={styles.stockName}>{m.model}</span>
                    <span>
                      {count(m.qty)} шт · {money(m.value)}
                    </span>
                  </span>
                ))}
                {stock.length > 3 && <span>ещё {plural(stock.length - 3, ["модель", "модели", "моделей"])}</span>}
              </>
            )
          }
          {...open("stock")}
        />
      </div>
    </>
  );
}

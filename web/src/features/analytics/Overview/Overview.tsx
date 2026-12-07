import { useMemo } from "react";
import {
  autoStep,
  buckets,
  buyoutsByHour,
  change,
  economics,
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
  type OverviewInput,
  type OverviewTotals,
  type Step,
} from "@/shared/analytics";
import { useListings } from "@/shared/listings";
import { useOrders } from "@/shared/orders";
import { useStock } from "@/shared/stock";
import type { Bar } from "../MiniChart/MiniChart";
import { OverviewTile, type Delta } from "../OverviewTile/OverviewTile";
import { PeriodControls, resolvePeriod, type AnalyticsPeriod, type PeriodChange } from "../PeriodControls/PeriodControls";
import { bucketLabel, count, dayLabel, hourLabel, money, percent, plural } from "../format";
import { tabLabel, type TabId } from "../tabs";
import styles from "./Overview.module.css";

// Экран «Обзор» — docs/ANALYTICS.md, раздел 8. Все цифры — из shared/analytics, здесь только раскладка.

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

type Props = {
  onOpen: (tab: TabId) => void;
  state: AnalyticsPeriod;
  onChange: PeriodChange;
};

export function Overview({ onOpen, state, onChange }: Props) {
  const orders = useOrders();
  const { models } = useStock();
  const { listings } = useListings();
  const { ads, tariff } = useAdStats();
  const expenses = useExpenses();
  const settings = useAnalyticsSettings();

  const on = today();
  const { kind, monthView, withPurchases } = state;
  const setWithPurchases = (v: boolean) => onChange((s) => ({ ...s, withPurchases: v }));

  const input: OverviewInput = useMemo(
    () => ({ orders, models, listings, ads, settings, expenses, tariff }),
    [orders, models, listings, ads, settings, expenses, tariff],
  );
  const eco = useMemo(() => economics(input), [input]);

  const { period, current, previous } = resolvePeriod(state, on);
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

  return (
    <>
      <PeriodControls state={state} onChange={onChange} monthView />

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

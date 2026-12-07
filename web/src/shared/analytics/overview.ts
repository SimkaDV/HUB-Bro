import type { Order } from "@/shared/orders";
import { adRows, expenseRows, isOverhead, overheadOf } from "./expenses";
import { inPeriod, toDay } from "./dates";
import { buyoutDay, isBuyout, orderCohort, profitSummary, type Economics, type EconomicsInput } from "./orders";
import type { Day, ExpensesState, Period, TariffDay } from "./types";

// Итоги периода для плиток «Обзора»: одна функция на период, её же зовут для каждого столбика.
// Описание — docs/ANALYTICS.md, разделы 5 («Сводка за период») и 8 («Обзор»).

export type OverviewInput = EconomicsInput & { expenses: ExpensesState; tariff?: TariffDay[] };

export type OverviewTotals = {
  /** Σ price выкупов по дате выкупа (себестоимость не нужна). */
  revenue: number;
  /** Выкупы периода без price — в выручку не вошли. */
  revenueNoPrice: number;
  /** Чистая прибыль: валовая − ручные и постоянные расходы − брак и списания. Закупки не входят. */
  net: number;
  /** Маржа: чистая / выручка. Нет выручки — null. */
  margin: number | null;
  /** Ручные и постоянные расходы, брак и списания периода. */
  overhead: number;
  /** Из них брак и списания (потери по цене поставки). */
  writeoffs: number;
  /** Были ли такие расходы в периоде — нет: «нет данных», а не 0. */
  hasOverhead: boolean;
  /** Закупки — суммы поставок по дате прихода. В прибыль не входят, на плитке «Расходы» — по выбору. */
  purchases: number;
  hasPurchases: boolean;
  /** Траты Авито на рекламу по дате. */
  ads: number;
  /** Загружены ли траты на рекламу за период — нет: «нет данных». */
  hasAds: boolean;
  /** Заказы по дате заказа, без отменённых. */
  orders: number;
  cancelled: number;
  /** Выкупы по дате выкупа. */
  buyouts: number;
  /** % выкупа по дате заказа (доля). */
  rate: number | null;
  /** Среди заказов периода есть незакрытые — % выкупа предварительный. */
  rateOpen: number;
  /** Реклама на выкуп в прибыли ещё может поменяться. */
  preliminary: boolean;
  /** Часть себестоимости — по средней. */
  costApprox: boolean;
  /** Выкупы без price или себестоимости — в прибыль не вошли. */
  profitSkipped: number;
};

/** Выкупы периода по дате выкупа (все, с ценой и без). */
export const buyoutsIn = (orders: Order[], p: Period) => orders.filter((o) => {
  const d = buyoutDay(o);
  return d != null && inPeriod(d, p);
});

/** Итоги периода. `eco` — экономика всех выкупов (economics), считается один раз. `on` — сегодня. */
export function overviewTotals(input: OverviewInput, eco: Economics, p: Period, on: Day): OverviewTotals {
  const bought = buyoutsIn(input.orders, p);
  const priced = bought.filter((o) => o.price != null);
  const revenue = priced.reduce((n, o) => n + (o.price ?? 0), 0);

  const profit = profitSummary(eco, p);
  const rows = expenseRows({ expenses: input.expenses, ads: input.ads, models: input.models, commission: [], tariff: input.tariff }, p, on);
  const overheadRows = rows.filter(isOverhead);
  const overhead = overheadOf(rows);
  const purchaseList = rows.filter((r) => r.category === "purchases");
  const ads = adRows(input.ads, p);
  const net = profit.gross - overhead;
  const cohort = orderCohort(input.orders, p);
  const skippedIds = new Set(eco.skipped.map((s) => s.orderId));

  return {
    revenue,
    revenueNoPrice: bought.length - priced.length,
    net,
    margin: revenue ? net / revenue : null,
    overhead,
    writeoffs: overheadRows.filter((r) => r.category === "writeoffs").reduce((n, r) => n + r.amount, 0),
    hasOverhead: overheadRows.length > 0,
    purchases: purchaseList.reduce((n, r) => n + r.amount, 0),
    hasPurchases: purchaseList.length > 0,
    ads: ads.reduce((n, r) => n + r.amount, 0),
    hasAds: ads.length > 0,
    orders: cohort.orders,
    cancelled: cohort.cancelled,
    buyouts: bought.length,
    rate: cohort.rate,
    rateOpen: cohort.open,
    preliminary: profit.preliminary,
    costApprox: profit.costApprox,
    profitSkipped: bought.filter((o) => skippedIds.has(o.id)).length,
  };
}

/** Разбивка дня по часам (0–23) по ISO-времени событий. */
function byHour(times: string[], day: Day): number[] {
  const out = Array<number>(24).fill(0);
  for (const t of times) if (toDay(t) === day) out[new Date(t).getHours()] += 1;
  return out;
}

/** Заказы дня по часам (по createdAt, без отменённых). */
export const ordersByHour = (orders: Order[], day: Day) =>
  byHour(orders.filter((o) => o.status !== "cancelled").map((o) => o.createdAt), day);

/** Выкупы дня по часам (когда в истории появился «Завершён»). */
export const buyoutsByHour = (orders: Order[], day: Day) =>
  byHour(
    orders.filter(isBuyout).map((o) => [...o.history].reverse().find((h) => h.status === "completed")?.at ?? o.createdAt),
    day,
  );

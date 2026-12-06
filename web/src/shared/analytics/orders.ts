import type { Listing } from "@/shared/listings";
import type { Order } from "@/shared/orders";
import type { Model } from "@/shared/stock";
import { inPeriod, stepPeriod, toDay } from "./dates";
import type { AdSpend, AnalyticsSettings, Day, Period } from "./types";

// Экономика заказов: выкупы, комиссия, себестоимость, реклама на выкуп, прибыль пары, сводка.
// Описание — docs/ANALYTICS.md, раздел 5. Всё считается на лету, ничего не хранится.

/** Заказ ещё может поменяться: не Завершён, не Отменён, не На складе, не Брак. */
const OPEN = new Set<Order["status"]>(["ordered", "packed", "sent", "inTransit", "arrived", "returnTransit", "returnCheck"]);
export const isOpen = (o: Order) => OPEN.has(o.status);

/** Дата заказа — только createdAt. */
export const orderDay = (o: Order): Day => toDay(o.createdAt);

/** Выкуп — заказ в «Завершён». */
export const isBuyout = (o: Order) => o.status === "completed";

/** Дата выкупа: когда в истории появился «Завершён». */
export function buyoutDay(o: Order): Day | undefined {
  if (!isBuyout(o)) return undefined;
  const at = [...o.history].reverse().find((h) => h.status === "completed")?.at;
  return at ? toDay(at) : orderDay(o);
}

/**
 * Комиссия Авито: из карточки заказа (`commission`, строка «Комиссия за продажу…»), если расширение её дочитало;
 * иначе price − payout. Нет ни того, ни другого — undefined.
 */
export const commission = (o: Order) => o.commission ?? (o.price != null && o.payout != null ? o.price - o.payout : undefined);

/** Где лежит себестоимость: заказ → цена за штуку поставки его джинсы. */
export type CostIndex = Map<string, { cost: number; exact: boolean }>;

/**
 * Себестоимость по каждому заказу. Джинса заказа (`unit.order`) знает свою поставку (`unit.batchId`) — берём её
 * цену за штуку. Не нашли джинсу — средняя цена непустых поставок модели, `exact: false`.
 */
export function costIndex(orders: Order[], models: Model[]): CostIndex {
  const out: CostIndex = new Map();
  const unitBatch = new Map<string, { model: Model; batchId: string }>();
  for (const m of models) for (const s of m.sizes) for (const u of s.units) unitBatch.set(u.order, { model: m, batchId: u.batchId });

  const avg = new Map<string, number>();
  for (const m of models) {
    const live = m.batches.filter((b) => !b.cancelledAt);
    const qty = live.reduce((n, b) => n + b.delivered.reduce((k, d) => k + d.qty, 0), 0);
    if (qty > 0) avg.set(m.name, live.reduce((n, b) => n + b.total, 0) / qty);
  }

  for (const o of orders) {
    const hit = unitBatch.get(o.id);
    const batch = hit?.model.batches.find((b) => b.id === hit.batchId);
    if (batch) out.set(o.id, { cost: batch.price, exact: true });
    else if (avg.has(o.product)) out.set(o.id, { cost: avg.get(o.product)!, exact: false });
  }
  return out;
}

/** Объявление → название модели (как в `order.product`). Нет привязки — в общий котёл. */
export function listingModels(listings: Listing[], models: Model[]): Map<string, string> {
  const byId = new Map(models.map((m) => [m.id, m.name]));
  const out = new Map<string, string>();
  for (const l of listings) {
    const name = l.modelId ? byId.get(l.modelId) : undefined;
    if (name) out.set(l.id, name);
  }
  return out;
}

const POOL = "";

export type AdAllocation = {
  /** Реклама на выкуп по каждому выкупленному заказу. */
  perOrder: Map<string, number>;
  /** Шаг, по которому посчитана реклама заказа — для подписи «по неделе 1–7 дек». */
  stepOf: Map<string, Period>;
  /** Реклама без выкупов: шаг (его начало) → сумма. */
  unattributed: Map<Day, number>;
  /** Шаги, где ещё есть открытые заказы — цифры предварительные. */
  preliminary: Set<Day>;
};

/**
 * Реклама на выкуп (по дате заказа). Для каждого шага:
 *   модель:  траты по объявлениям модели / выкупы модели среди заказов шага
 *   котёл:   траты без объявления и по непривязанным / все выкупы среди заказов шага
 * Нет выкупов, на кого делить, — сумма уходит в «реклама без выкупов» этого шага.
 */
export function allocateAds(orders: Order[], ads: AdSpend[], itemModel: Map<string, string>, settings: AnalyticsSettings): AdAllocation {
  const step = settings.adStep;
  type Bucket = { period: Period; spend: Map<string, number>; buyouts: Map<string, Order[]>; all: Order[]; open: boolean };
  const steps = new Map<Day, Bucket>();
  const bucket = (d: Day) => {
    const p = stepPeriod(d, step);
    let b = steps.get(p.from);
    if (!b) steps.set(p.from, (b = { period: p, spend: new Map(), buyouts: new Map(), all: [], open: false }));
    return b;
  };

  for (const a of ads) {
    const b = bucket(a.date);
    const key = (a.itemId && itemModel.get(a.itemId)) || POOL;
    b.spend.set(key, (b.spend.get(key) ?? 0) + a.amount);
  }
  for (const o of orders) {
    if (o.status === "cancelled") continue;
    const b = bucket(orderDay(o));
    if (isOpen(o)) b.open = true;
    if (!isBuyout(o)) continue;
    b.all.push(o);
    b.buyouts.set(o.product, [...(b.buyouts.get(o.product) ?? []), o]);
  }

  const res: AdAllocation = { perOrder: new Map(), stepOf: new Map(), unattributed: new Map(), preliminary: new Set() };
  const add = (o: Order, v: number) => res.perOrder.set(o.id, (res.perOrder.get(o.id) ?? 0) + v);
  for (const [start, b] of steps) {
    if (b.open) res.preliminary.add(start);
    let lost = 0;
    for (const [key, spend] of b.spend) {
      const share = key === POOL ? b.all : b.buyouts.get(key) ?? [];
      if (share.length === 0) lost += spend;
      else share.forEach((o) => add(o, spend / share.length));
    }
    b.all.forEach((o) => {
      if (!res.perOrder.has(o.id)) res.perOrder.set(o.id, 0);
      res.stepOf.set(o.id, b.period);
    });
    if (lost > 0) res.unattributed.set(start, lost);
  }
  return res;
}

/** Разбор одного выкупа: лесенка от цены до прибыли. */
export type OrderEconomics = {
  orderId: string;
  /** Дата выкупа. */
  day: Day;
  price: number;
  commission: number;
  ads: number;
  cost: number;
  tax: number;
  profit: number;
  /** Шаг рекламы, по которому посчитано. */
  adStep?: Period;
  /** Себестоимость по средней, джинсу не нашли. */
  costApprox: boolean;
  /** Шаг ещё не закрыт — реклама на выкуп может поменяться. */
  preliminary: boolean;
};

export type EconomicsInput = {
  orders: Order[];
  models: Model[];
  listings: Listing[];
  ads: AdSpend[];
  settings: AnalyticsSettings;
};

/**
 * Экономика всех выкупов. Заказы без price/payout или без себестоимости — в `skipped` с причиной:
 * их не считаем в прибыль, а показываем пометкой.
 */
export function economics({ orders, models, listings, ads, settings }: EconomicsInput) {
  const costs = costIndex(orders, models);
  const alloc = allocateAds(orders, ads, listingModels(listings, models), settings);
  const rows: OrderEconomics[] = [];
  const skipped: { orderId: string; reason: "noPrice" | "noCost" }[] = [];

  for (const o of orders) {
    const day = buyoutDay(o);
    if (!day) continue;
    const com = commission(o);
    if (o.price == null || com == null) {
      skipped.push({ orderId: o.id, reason: "noPrice" });
      continue;
    }
    const c = costs.get(o.id);
    if (!c) {
      skipped.push({ orderId: o.id, reason: "noCost" });
      continue;
    }
    const adv = alloc.perOrder.get(o.id) ?? 0;
    const tax = (o.price * settings.taxPercent) / 100;
    const step = alloc.stepOf.get(o.id);
    rows.push({
      orderId: o.id,
      day,
      price: o.price,
      commission: com,
      ads: adv,
      cost: c.cost,
      tax,
      profit: o.price - com - adv - c.cost - tax,
      adStep: step,
      costApprox: !c.exact,
      preliminary: step ? alloc.preliminary.has(step.from) : false,
    });
  }
  return { rows, skipped, unattributed: alloc.unattributed, preliminary: alloc.preliminary };
}

export type Economics = ReturnType<typeof economics>;

/** Заказы периода по дате заказа (без отменённых) и сколько из них выкупили. % выкупа — по дате заказа. */
export function orderCohort(orders: Order[], p: Period) {
  const placed = orders.filter((o) => inPeriod(orderDay(o), p));
  const live = placed.filter((o) => o.status !== "cancelled");
  const bought = live.filter(isBuyout).length;
  return {
    orders: live.length,
    cancelled: placed.length - live.length,
    buyouts: bought,
    /** Ещё не закрыты — % выкупа предварительный. */
    open: live.filter(isOpen).length,
    rate: live.length ? bought / live.length : null,
  };
}

/** Сводка прибыли за период (выкупы по дате выкупа). Ручные расходы прибавляет вызывающий — см. expenses.ts. */
export function profitSummary(eco: Economics, p: Period) {
  const rows = eco.rows.filter((r) => inPeriod(r.day, p));
  const sum = (f: (r: OrderEconomics) => number) => rows.reduce((n, r) => n + f(r), 0);
  const unattributed = [...eco.unattributed].filter(([start]) => inPeriod(start, p)).reduce((n, [, v]) => n + v, 0);
  const pairsProfit = sum((r) => r.profit);
  return {
    buyouts: rows.length,
    revenue: sum((r) => r.price),
    commission: sum((r) => r.commission),
    ads: sum((r) => r.ads),
    cost: sum((r) => r.cost),
    tax: sum((r) => r.tax),
    unattributedAds: unattributed,
    gross: pairsProfit - unattributed,
    preliminary: rows.some((r) => r.preliminary),
    costApprox: rows.some((r) => r.costApprox),
  };
}

/** Сверка комиссии: по нашим выкупам против дневной комиссии Авито за период. */
export function commissionCheck(eco: Economics, avito: { date: Day; amount: number }[], p: Period) {
  const ours = eco.rows.filter((r) => inPeriod(r.day, p)).reduce((n, r) => n + r.commission, 0);
  const days = avito.filter((c) => inPeriod(c.date, p));
  if (days.length === 0) return { ours, avito: null, diff: null };
  const theirs = days.reduce((n, c) => n + c.amount, 0);
  return { ours, avito: theirs, diff: ours - theirs };
}

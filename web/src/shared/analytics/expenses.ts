import type { Model } from "@/shared/stock";
import { addDays, addMonths, daysInMonth, inPeriod, monthOf, toDay } from "./dates";
import type { AdSpend, Day, ExpenseCategory, ExpenseRow, ExpensesState, ManualCategory, Month, Period, Recurring, TariffDay } from "./types";

// Расходы за период: ручные (с размазыванием), постоянные по месяцам, реклама Авито, закупки из поставок,
// брак и списания со склада (по цене поставки).
// Комиссия в строки расходов приходит из экономики заказов (orders.ts) — её передаёт вызывающий.
// Описание — docs/ANALYTICS.md, разделы 3–4.

export const CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  ads: "Реклама",
  commission: "Комиссия Авито",
  tariff: "Тариф Авито",
  purchases: "Закупки",
  salary: "Зарплаты",
  tokens: "Токены бота",
  logistics: "Логистика",
  subscriptions: "Подписки",
  supplies: "Расходники",
  equipment: "Оборудование",
  other: "Прочее",
  savings: "Накопления",
  writeoffs: "Брак и списания",
};

export const MANUAL_CATEGORIES: ManualCategory[] = [
  "salary",
  "subscriptions",
  "tokens",
  "logistics",
  "supplies",
  "equipment",
  "other",
  "savings",
];

/** Не входят в прибыль: закупки (товар — в «Деньги» и «Товар») и накопления (деньги отложены, а не потрачены). */
export const NOT_IN_PROFIT = new Set<ExpenseCategory>(["purchases", "savings"]);

const pad = (n: number) => String(n).padStart(2, "0");
const dayIn = (m: Month, day: number): Day => `${m}-${pad(Math.min(day, daysInMonth(m)))}`;

/** Сумма постоянного расхода в месяце: последняя запись истории с `from` ≤ месяца. */
export function recurringAmount(r: Recurring, m: Month): number | undefined {
  const sorted = [...r.amounts].sort((a, b) => a.from.localeCompare(b.from));
  if (!sorted.length || m < sorted[0].from || (r.endMonth && m > r.endMonth)) return undefined;
  return sorted.filter((a) => a.from <= m).at(-1)?.amount;
}

/** Начисления постоянного расхода, попавшие в период (не позже `upTo` — будущее не начисляем). */
export function recurringRows(r: Recurring, p: Period, upTo: Day): ExpenseRow[] {
  const out: ExpenseRow[] = [];
  const first = [...r.amounts].sort((a, b) => a.from.localeCompare(b.from))[0]?.from;
  if (!first) return out;
  for (let m = monthOf(p.from) > first ? monthOf(p.from) : first; m <= monthOf(p.to); m = addMonths(m, 1)) {
    const amount = recurringAmount(r, m);
    const date = dayIn(m, r.day);
    if (amount == null || date > upTo || !inPeriod(date, p)) continue;
    out.push({ date, category: r.category, amount, source: "recurring", ref: r.id, note: r.name });
  }
  return out;
}

/** Ручные расходы периода. Размазанный — равными долями 1-го числа каждого месяца (первая доля — в день покупки). */
export function manualRows(state: ExpensesState, p: Period): ExpenseRow[] {
  const out: ExpenseRow[] = [];
  for (const e of state.expenses) {
    if (e.deletedAt) continue;
    const n = Math.max(1, Math.floor(e.spreadMonths ?? 1));
    for (let i = 0; i < n; i++) {
      const date = i === 0 ? e.date : `${addMonths(monthOf(e.date), i)}-01`;
      if (inPeriod(date, p)) out.push({ date, category: e.category, amount: e.amount / n, source: "manual", ref: e.id, note: e.note });
    }
  }
  return out;
}

/** Реклама Авито по дням (сумма по объявлениям за день — одна строка). */
export function adRows(ads: AdSpend[], p: Period): ExpenseRow[] {
  const byDay = new Map<Day, number>();
  for (const a of ads) if (inPeriod(a.date, p)) byDay.set(a.date, (byDay.get(a.date) ?? 0) + a.amount);
  return [...byDay].map(([date, amount]) => ({ date, category: "ads", amount, source: "avito" }));
}

/** Закупки — суммы поставок по дате прихода, без отменённых. */
export function purchaseRows(models: Model[], p: Period): ExpenseRow[] {
  return models.flatMap((m) =>
    m.batches
      .filter((b) => !b.cancelledAt && inPeriod(b.date, p))
      .map((b) => ({ date: b.date, category: "purchases" as const, amount: b.total, source: "stock" as const, ref: b.id, note: `${m.name} · ${b.name}` })),
  );
}

const WRITEOFF_REASON: Record<string, string> = { defect: "брак", lost: "потеря", other: "другое" };

/**
 * Брак и списания — потеря денег: штуки × цена за штуку поставки, по дате списания. Не считаем отменённые и
 * «Ошибку» (это исправление учёта, а не потеря). Брак из возврата (`fromReturn`) — такое же списание с причиной «брак».
 */
export function writeoffRows(models: Model[], p: Period): ExpenseRow[] {
  return models.flatMap((m) =>
    (m.writeOffs ?? [])
      .filter((w) => !w.cancelledAt && w.reason !== "mistake" && inPeriod(toDay(w.at), p))
      .map((w) => {
        const price = m.batches.find((b) => b.id === w.batchId)?.price ?? 0;
        const what = w.fromReturn ? `брак из возврата №${w.fromReturn}` : WRITEOFF_REASON[w.reason] ?? w.reason;
        return {
          date: toDay(w.at),
          category: "writeoffs" as const,
          amount: w.qty * price,
          source: "stock" as const,
          ref: w.id,
          note: `${m.name} · ${w.size} · ${w.qty} шт · ${what}`,
        };
      }),
  );
}

/**
 * Все строки расходов периода. `commission` — комиссия по выкупам [день, сумма] из экономики заказов.
 * `upTo` — сегодня: постоянные расходы не начисляем вперёд.
 */
export function expenseRows(
  input: { expenses: ExpensesState; ads: AdSpend[]; models: Model[]; commission: [Day, number][]; tariff?: TariffDay[] },
  p: Period,
  upTo: Day,
): ExpenseRow[] {
  const commissionByDay = new Map<Day, number>();
  for (const [d, v] of input.commission) if (inPeriod(d, p)) commissionByDay.set(d, (commissionByDay.get(d) ?? 0) + v);
  return [
    ...manualRows(input.expenses, p),
    ...input.expenses.recurring.flatMap((r) => recurringRows(r, p, upTo)),
    ...adRows(input.ads, p),
    ...(input.tariff ?? [])
      .filter((t) => inPeriod(t.date, p))
      .map((t) => ({ date: t.date, category: "tariff" as const, amount: t.amount, source: "avito" as const, note: "подписка на инструменты" })),
    ...[...commissionByDay].map(([date, amount]) => ({ date, category: "commission" as const, amount, source: "orders" as const })),
    ...purchaseRows(input.models, p),
    ...writeoffRows(input.models, p),
  ].sort((a, b) => b.date.localeCompare(a.date));
}

/** Итоги по категориям. */
export function byCategory(rows: ExpenseRow[]): Map<ExpenseCategory, number> {
  const out = new Map<ExpenseCategory, number>();
  for (const r of rows) out.set(r.category, (out.get(r.category) ?? 0) + r.amount);
  return out;
}

/**
 * Строка вычитается из валовой прибыли: ручные, постоянные, тариф Авито, брак и списания. Реклама и комиссия уже в паре,
 * закупки и накопления в прибыль не входят.
 */
export const isOverhead = (r: ExpenseRow) =>
  !NOT_IN_PROFIT.has(r.category) &&
  (r.source === "manual" || r.source === "recurring" || r.category === "writeoffs" || r.category === "tariff");

export const overheadOf = (rows: ExpenseRow[]) => rows.filter(isOverhead).reduce((n, r) => n + r.amount, 0);

/** Комиссия по выкупам [день выкупа, сумма] — из экономики заказов, для строк расходов. */
export const commissionDays = (rows: { day: Day; commission: number }[]): [Day, number][] =>
  rows.map((r) => [r.day, r.commission]);

/** Постоянный расход идёт в месяце `m` (есть сумма и не отменён). */
export const isRecurringActive = (r: Recurring, m: Month) => recurringAmount(r, m) != null;

/** Постоянные в месяц: суммы идущих в месяце `m`. */
export const recurringMonthly = (list: Recurring[], m: Month) =>
  list.reduce((n, r) => n + (recurringAmount(r, m) ?? 0), 0);

/** Ближайшие списания постоянных: от завтра на `days` дней вперёд (по умолчанию неделя). */
export function upcomingRecurring(list: Recurring[], on: Day, days = 7): { recurring: Recurring; date: Day; amount: number }[] {
  const out: { recurring: Recurring; date: Day; amount: number }[] = [];
  const to = addDays(on, days);
  for (const r of list) {
    for (let m = monthOf(on); m <= monthOf(to); m = addMonths(m, 1)) {
      const date = dayIn(m, r.day);
      const amount = recurringAmount(r, m);
      if (amount != null && date > on && date <= to) out.push({ recurring: r, date, amount });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Сколько постоянных ещё спишется в текущем месяце после сегодня. */
export function recurringLeftThisMonth(list: Recurring[], on: Day) {
  const m = monthOf(on);
  return list.reduce((n, r) => {
    const amount = recurringAmount(r, m);
    return amount != null && dayIn(m, r.day) > on ? n + amount : n;
  }, 0);
}

/** Последний месяц, за который постоянный уже списан на `on`: день списания прошёл — этот месяц, нет — прошлый. */
export const lastChargedMonth = (r: Recurring, on: Day): Month =>
  dayIn(monthOf(on), r.day) <= on ? monthOf(on) : addMonths(monthOf(on), -1);

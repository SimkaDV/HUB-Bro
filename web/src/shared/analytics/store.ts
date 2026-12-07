import { newId } from "@/shared/lib/id";
import { createStore } from "@/shared/lib/store";
import type { AdSpend, AdStatsState, AnalyticsSettings, CommissionDay, Day, Expense, ExpensesState, ManualCategory, Month, TariffDay } from "./types";

// Хранилища аналитики. Все три — на сервере (shared/lib/sync.ts), как склад и заказы. Описание — docs/ANALYTICS.md, раздел 3.

export const DEFAULT_SETTINGS: AnalyticsSettings = { adStep: "week", taxPercent: 0 };

export const expensesStore = createStore<ExpensesState>("hubbro.expenses.v1", () => ({ expenses: [], recurring: [] }));
export const adStatsStore = createStore<AdStatsState>("hubbro.adstats.v1", () => ({ ads: [], commission: [], tariff: [] }));
export const analyticsSettingsStore = createStore<AnalyticsSettings>("hubbro.analytics.settings.v1", () => DEFAULT_SETTINGS);

export const useExpenses = expensesStore.use;
export const useAdStats = adStatsStore.use;
export const useAnalyticsSettings = analyticsSettingsStore.use;

/**
 * Траты Авито по дням за [from, to]: дни этого отрезка заменяются целиком (повторная загрузка не задваивает,
 * поправки Авито задним числом подхватываются). Траты по объявлениям (`itemId` не null) не трогаем.
 */
export function replaceAvitoDays(from: Day, to: Day, data: { ads: AdSpend[]; commission: CommissionDay[]; tariff: TariffDay[] }) {
  const outside = (d: Day) => d < from || d > to;
  const byDate = <T extends { date: Day }>(list: T[]) => [...list].sort((a, b) => a.date.localeCompare(b.date));
  adStatsStore.set((s) => ({
    ads: byDate([...s.ads.filter((a) => a.itemId !== null || outside(a.date)), ...data.ads]),
    commission: byDate([...s.commission.filter((c) => outside(c.date)), ...data.commission]),
    tariff: byDate([...(s.tariff ?? []).filter((t) => outside(t.date)), ...data.tariff]),
    syncedAt: new Date().toISOString(),
  }));
}

export function setAnalyticsSettings(patch: Partial<AnalyticsSettings>) {
  analyticsSettingsStore.set((s) => ({
    ...s,
    ...patch,
    taxPercent: Math.max(0, patch.taxPercent ?? s.taxPercent),
  }));
}

// Расходы: ручные и постоянные. Удаление — совсем, после «Вы уверены?» (правило 9); отмена постоянного — последний месяц.

export function addExpense(e: Omit<Expense, "id" | "addedAt">): string {
  const id = newId();
  expensesStore.set((s) => ({ ...s, expenses: [...s.expenses, { ...e, id, addedAt: new Date().toISOString() }] }));
  return id;
}

/** Удалить ручной расход совсем (после «Вы уверены?»). */
export function deleteExpense(id: string) {
  expensesStore.set((s) => ({ ...s, expenses: s.expenses.filter((e) => e.id !== id) }));
}

export function addRecurring(r: { name: string; category: ManualCategory; day: number; from: Month; amount: number }): string {
  const id = newId();
  const day = Math.min(28, Math.max(1, Math.round(r.day)));
  expensesStore.set((s) => ({
    ...s,
    recurring: [
      ...s.recurring,
      { id, name: r.name, category: r.category, day, amounts: [{ from: r.from, amount: r.amount }], addedAt: new Date().toISOString() },
    ],
  }));
  return id;
}

/** Новая сумма с месяца `from`: прошлые месяцы не меняются, запись того же месяца заменяется. */
export function setRecurringAmount(id: string, from: Month, amount: number) {
  expensesStore.set((s) => ({
    ...s,
    recurring: s.recurring.map((r) =>
      r.id === id
        ? { ...r, amounts: [...r.amounts.filter((a) => a.from !== from), { from, amount }].sort((a, b) => a.from.localeCompare(b.from)) }
        : r,
    ),
  }));
}

/** Отменить постоянный: `endMonth` — последний месяц начисления. `undefined` — вернуть (отмена отмены). */
export function setRecurringEnd(id: string, endMonth: Month | undefined) {
  expensesStore.set((s) => ({ ...s, recurring: s.recurring.map((r) => (r.id === id ? { ...r, endMonth } : r)) }));
}

/** Удалить постоянный совсем: пропадут и прошлые списания. Отменённую подписку лучше «Отменить». */
export function deleteRecurring(id: string) {
  expensesStore.set((s) => ({ ...s, recurring: s.recurring.filter((r) => r.id !== id) }));
}

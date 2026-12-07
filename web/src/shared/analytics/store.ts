import { newId } from "@/shared/lib/id";
import { createStore } from "@/shared/lib/store";
import type { AdSpend, AdStatsState, AnalyticsSettings, CommissionDay, Expense, ExpensesState, ManualCategory, Month } from "./types";

// Хранилища аналитики. Все три — на сервере (shared/lib/sync.ts), как склад и заказы. Описание — docs/ANALYTICS.md, раздел 3.

export const DEFAULT_SETTINGS: AnalyticsSettings = { adStep: "week", taxPercent: 0 };

export const expensesStore = createStore<ExpensesState>("hubbro.expenses.v1", () => ({ expenses: [], recurring: [] }));
export const adStatsStore = createStore<AdStatsState>("hubbro.adstats.v1", () => ({ ads: [], commission: [] }));
export const analyticsSettingsStore = createStore<AnalyticsSettings>("hubbro.analytics.settings.v1", () => DEFAULT_SETTINGS);

export const useExpenses = expensesStore.use;
export const useAdStats = adStatsStore.use;
export const useAnalyticsSettings = analyticsSettingsStore.use;

/** Траты из Авито: тот же день и объявление заменяются — повторная загрузка не задваивает. */
export function mergeAdSpend(ads: AdSpend[], commission: CommissionDay[] = []) {
  const adKey = (a: AdSpend) => `${a.date}|${a.itemId ?? ""}`;
  adStatsStore.set((s) => {
    const nextAds = new Map(s.ads.map((a) => [adKey(a), a]));
    ads.forEach((a) => nextAds.set(adKey(a), a));
    const nextCommission = new Map(s.commission.map((c) => [c.date, c]));
    commission.forEach((c) => nextCommission.set(c.date, c));
    return {
      ads: [...nextAds.values()].sort((a, b) => a.date.localeCompare(b.date)),
      commission: [...nextCommission.values()].sort((a, b) => a.date.localeCompare(b.date)),
      syncedAt: new Date().toISOString(),
    };
  });
}

export function setAnalyticsSettings(patch: Partial<AnalyticsSettings>) {
  analyticsSettingsStore.set((s) => ({
    ...s,
    ...patch,
    taxPercent: Math.max(0, patch.taxPercent ?? s.taxPercent),
  }));
}

// Расходы: ручные и постоянные. Ничего не стирается (правило 9) — удаление ставит отметку, отмена — последний месяц.

export function addExpense(e: Omit<Expense, "id" | "addedAt">): string {
  const id = newId();
  expensesStore.set((s) => ({ ...s, expenses: [...s.expenses, { ...e, id, addedAt: new Date().toISOString() }] }));
  return id;
}

/** Удалить ручной расход: запись остаётся с `deletedAt`, в расчёты не идёт. */
export function deleteExpense(id: string) {
  const at = new Date().toISOString();
  expensesStore.set((s) => ({ ...s, expenses: s.expenses.map((e) => (e.id === id ? { ...e, deletedAt: at } : e)) }));
}

export function restoreExpense(id: string) {
  expensesStore.set((s) => ({
    ...s,
    expenses: s.expenses.map((e) => (e.id === id ? { ...e, deletedAt: undefined } : e)),
  }));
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

import { createStore } from "@/shared/lib/store";
import type { AdSpend, AdStatsState, AnalyticsSettings, CommissionDay, ExpensesState } from "./types";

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

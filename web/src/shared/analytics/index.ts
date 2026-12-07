// Аналитика и экономика: хранилища расходов, трат Авито и настроек + расчёты. Описание — docs/ANALYTICS.md.
export * from "./types";
export * from "./dates";
export * from "./orders";
export * from "./expenses";
export * from "./stock";
export * from "./overview";
export * from "./avitoSync";
export {
  DEFAULT_SETTINGS,
  addExpense,
  addRecurring,
  deleteExpense,
  deleteRecurring,
  setRecurringAmount,
  setRecurringEnd,
  adStatsStore,
  analyticsSettingsStore,
  expensesStore,
  replaceAvitoDays,
  setAnalyticsSettings,
  useAdStats,
  useAnalyticsSettings,
  useExpenses,
} from "./store";

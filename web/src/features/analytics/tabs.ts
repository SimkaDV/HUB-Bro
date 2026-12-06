// Вкладки раздела «Аналитика» — docs/ANALYTICS.md, раздел 1.

export type TabId = "overview" | "expenses" | "stock" | "demand" | "income";

export const TABS: { id: TabId; label: string }[] = [
  { id: "overview", label: "Обзор" },
  { id: "expenses", label: "Расходы" },
  { id: "stock", label: "Товар и закупки" },
  { id: "demand", label: "Спрос" },
  { id: "income", label: "Доход и прибыль" },
];

export const tabLabel = (id: TabId) => TABS.find((t) => t.id === id)!.label;

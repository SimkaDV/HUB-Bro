import type { ExpenseCategory } from "@/shared/analytics";

// Цвета категорий расходов в кольце, столбиках и списке — docs/DESIGN.md, «Графики аналитики».
// Приглушённые под бежевый фон; закупки и накопления (не в прибыли) — серые тона.

export const CATEGORY_COLOR: Record<ExpenseCategory, string> = {
  ads: "#5f8fbd",
  commission: "#8c7bb0",
  tariff: "#7aa6a1",
  salary: "#3e6e5c",
  subscriptions: "#6e8f3e",
  tokens: "#c9a43a",
  logistics: "#d08a4e",
  supplies: "#a8738f",
  equipment: "#4f5d75",
  other: "#9a9585",
  writeoffs: "#b5523f",
  purchases: "#6b675d",
  savings: "#2f2d28",
};

/** Порядок категорий в легенде и столбиках: сначала то, что вычитается из прибыли. */
export const CATEGORY_ORDER: ExpenseCategory[] = [
  "ads",
  "commission",
  "tariff",
  "salary",
  "subscriptions",
  "tokens",
  "logistics",
  "supplies",
  "equipment",
  "writeoffs",
  "other",
  "purchases",
  "savings",
];

// Модель данных аналитики. Описание — docs/ANALYTICS.md

/** Местный день, YYYY-MM-DD. */
export type Day = string;
/** Месяц, YYYY-MM. */
export type Month = string;

/** Шаг разбивки: день, неделя (с понедельника), месяц. */
export type Step = "day" | "week" | "month";

/** Период — дни включительно. */
export type Period = { from: Day; to: Day };

/** Все категории расходов. Реклама, комиссия, закупки и брак со списаниями приходят сами, остальные вводятся руками. */
export type ExpenseCategory =
  | "ads"
  | "commission"
  | "purchases"
  | "salary"
  | "tokens"
  | "logistics"
  | "subscriptions"
  | "supplies"
  | "equipment"
  | "other"
  | "savings"
  | "writeoffs";

export type ManualCategory = Exclude<ExpenseCategory, "ads" | "commission" | "purchases" | "writeoffs">;

/** Разовый ручной расход. */
export type Expense = {
  id: string;
  date: Day;
  category: ManualCategory;
  /** ₽ */
  amount: number;
  note?: string;
  /** Размазать на N месяцев, начиная с месяца `date` (оборудование). */
  spreadMonths?: number;
  addedAt: string;
  /** Удалён: запись остаётся, в расчёты не идёт. */
  deletedAt?: string;
};

/** Постоянный (ежемесячный) расход. Начисления не хранятся — считаются по месяцам. */
export type Recurring = {
  id: string;
  name: string;
  category: ManualCategory;
  /** День списания, 1–28. */
  day: number;
  /** История суммы: каждая действует с месяца `from`. Первый `from` — начало. */
  amounts: { from: Month; amount: number }[];
  /** Последний месяц начисления (пауза / отмена). Нет — идёт дальше. */
  endMonth?: Month;
  addedAt: string;
};

/** Траты на рекламу Авито за день. `itemId: null` — сумма за день без разбивки по объявлениям. */
export type AdSpend = { date: Day; itemId: string | null; amount: number };

/** Комиссия Авито за день — только для сверки с комиссией по заказам. */
export type CommissionDay = { date: Day; amount: number };

export type ExpensesState = { expenses: Expense[]; recurring: Recurring[] };

export type AdStatsState = {
  ads: AdSpend[];
  commission: CommissionDay[];
  /** Когда последний раз загружали из Авито, ISO. */
  syncedAt?: string;
};

export type AnalyticsSettings = {
  /** Шаг рекламы на выкуп. */
  adStep: Step;
  /** Налог, % от цены продажи. */
  taxPercent: number;
};

/** Строка расходов за период — общая для ручных, постоянных и автоматических. */
export type ExpenseRow = {
  date: Day;
  category: ExpenseCategory;
  amount: number;
  source: "manual" | "recurring" | "avito" | "orders" | "stock";
  /** Откуда: id расхода, постоянного расхода, поставки или объявления. */
  ref?: string;
  note?: string;
};

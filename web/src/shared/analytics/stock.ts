import type { Order } from "@/shared/orders";
import type { Model } from "@/shared/stock";

// Товар и деньги «сейчас»: на руках, в товаре, в пути. Описание — docs/ANALYTICS.md, раздел 5 («Товар»).

export type StockOnHand = {
  model: string;
  category: string;
  /** Штук на полке (без резервов). */
  qty: number;
  /** Деньги по себестоимости: штуки × цена своей поставки. */
  value: number;
  sizes: { size: string; qty: number }[];
};

/** Товар на руках по моделям (без архивных), от большего к меньшему. */
export function stockOnHand(models: Model[]): StockOnHand[] {
  return models
    .filter((m) => !m.archived)
    .map((m) => {
      const price = new Map(m.batches.map((b) => [b.id, b.price]));
      const sizes = m.sizes.map((s) => ({ size: s.size, qty: s.stock.reduce((n, x) => n + x.qty, 0) }));
      const value = m.sizes.reduce((n, s) => n + s.stock.reduce((k, x) => k + x.qty * (price.get(x.batchId) ?? 0), 0), 0);
      return { model: m.name, category: m.category, qty: sizes.reduce((n, s) => n + s.qty, 0), value, sizes };
    })
    .filter((m) => m.qty > 0)
    .sort((a, b) => b.qty - a.qty);
}

export const stockTotals = (list: StockOnHand[]) => ({
  qty: list.reduce((n, m) => n + m.qty, 0),
  value: list.reduce((n, m) => n + m.value, 0),
});

/** Деньги в пути: заказы, которые сдали в доставку и ещё не выкупили. */
const ON_THE_WAY = new Set<Order["status"]>(["sent", "inTransit", "arrived"]);

export function moneyOnTheWay(orders: Order[]) {
  const list = orders.filter((o) => ON_THE_WAY.has(o.status));
  return {
    orders: list.length,
    sum: list.reduce((n, o) => n + (o.price ?? 0), 0),
    /** Едут к покупателю: «Отправлен», «В доставке». */
    travelling: list.filter((o) => o.status !== "arrived").length,
    /** Ждут на пункте выдачи: «Приехал». */
    atPickup: list.filter((o) => o.status === "arrived").length,
    /** Без цены — сумма неполная. */
    noPrice: list.filter((o) => o.price == null).length,
  };
}

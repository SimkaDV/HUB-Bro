import type { Order } from "./types";

// Разбор возвратов. Описание — docs/ORDERS.md, разделы 5 и 7. Тут меняется только заказ: склад двигает сверка
// (shared/fulfillment/reserve.ts) — «На складе» кладёт джинсу на полку, «Брак» списывает.

export type ReturnVerdict = "returnStock" | "defect";

/** Разобрать возврат: «На полку» (`returnStock`) или «Брак» (`defect`). Только у заказа «Возврат на проверке». */
export function resolveReturn(orders: Order[], id: string, verdict: ReturnVerdict, at = new Date().toISOString()): Order[] {
  return orders.map((o) =>
    o.id === id && o.status === "returnCheck" ? { ...o, status: verdict, history: [...o.history, { status: verdict, at }] } : o,
  );
}

/** День запуска склада: заказы раньше него продавали без учёта, у старых возвратов нет ни размера, ни джинсы. */
export const STOCK_START = "2026-11-18";

/** Старые возвраты без размера: «Возврат» или «Возврат на проверке», без размера и заказаны до запуска склада. */
export const isOldReturn = (o: Order) =>
  (o.status === "returnTransit" || o.status === "returnCheck") && !o.size && o.createdAt.slice(0, 10) < STOCK_START;

/**
 * Разово закрыть старые возвраты: в «На складе» без движения склада — джинсы у них нет, сверка ничего не двигает.
 * Возвращает те же заказы, если закрывать нечего.
 */
export function closeOldReturns(orders: Order[], at = new Date().toISOString()): Order[] {
  if (!orders.some(isOldReturn)) return orders;
  return orders.map((o) => (isOldReturn(o) ? { ...o, status: "returnStock", history: [...o.history, { status: "returnStock", at }] } : o));
}

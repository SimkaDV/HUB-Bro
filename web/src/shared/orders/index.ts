// Заказы нужны нескольким разделам (заказы, комплектация, пульт, склад), поэтому живут в shared.
// Хранятся в браузере и на сервере (shared/lib/sync.ts); по умолчанию пусто, приходят из расширения Авито.
import { createStore } from "@/shared/lib/store";
import { closeOldReturns, resolveReturn, type ReturnVerdict } from "./returns";
import type { Order } from "./types";

export {
  chatUrl,
  formatDispatch,
  formatOrderId,
  formatShipBy,
  GROUPS,
  PROBLEM_LABEL,
  SERVICE_LABEL,
  SERVICES,
  STATUS_META,
  type OrderGroup,
} from "./statuses";
export { AVITO_SERVICE, AVITO_STATUS, applyAvitoStatus, avitoService, type AvitoStatusEffect } from "./avito";
export { mergeAvitoBatch, parseAvitoBatch, parseShipBy, type AvitoBatch, type AvitoOrder, type ImportReport } from "./avitoImport";
export { closeOldReturns, isOldReturn, resolveReturn, STOCK_START, type ReturnVerdict } from "./returns";
export type { DeliveryService, Order, OrderProblem, OrderStatus, StatusChange } from "./types";

const STORAGE_KEY = "hubbro.orders.v3";

export const ordersStore = createStore<Order[]>(STORAGE_KEY, () => [], (saved) => saved as Order[]);

export const useOrders = ordersStore.use;

/**
 * Старый «Завершён», которому размер выбирают руками: размера не было или его уже выбрали после выкупа.
 * Обычный завершённый (размер был до отправки) не правится. ORDERS.md, раздел 6.
 */
export const isLateSizable = (o: Order) => o.status === "completed" && (!o.size || o.manualSize?.closed === true);

/**
 * Размер руками, пока нет бота Гришки (ORDERS.md, раздел 6). У «Заказан» (заказ в партии на пульте не трогаем —
 * это проверяет экран) и у старого «Завершён» (`isLateSizable`). Резерв или джинсу «Продана» дальше ведёт сверка.
 */
export function setOrderSize(id: string, size: string) {
  ordersStore.set((orders) =>
    orders.map((o) => {
      if (o.id !== id || o.size === size) return o;
      if (o.status === "ordered") return { ...o, size, manualSize: o.manualSize ?? { original: o.size } };
      if (isLateSizable(o)) return { ...o, size, manualSize: o.manualSize ?? { original: o.size, closed: true } };
      return o;
    }),
  );
}

/** Склад: разбор возврата — «На полку» или «Брак», один или пачкой. Склад дальше двигает сверка. */
export function settleReturn(ids: string | string[], verdict: ReturnVerdict) {
  ordersStore.set((orders) => resolveReturn(orders, ids, verdict));
}

/** Склад → Настройки: разово закрыть старые возвраты без размера (до запуска склада) как «На складе». */
export function closeOldReturnsNow() {
  ordersStore.set((orders) => closeOldReturns(orders));
}

/** Вернуть размер, который был до первой ручной правки; не было — заказ снова без размера. */
export function resetOrderSize(id: string) {
  ordersStore.set((orders) =>
    orders.map((o) => {
      if (o.id !== id || !o.manualSize || !(o.status === "ordered" || isLateSizable(o))) return o;
      const { manualSize, size: _, ...rest } = o;
      return manualSize.original ? { ...rest, size: manualSize.original } : rest;
    }),
  );
}

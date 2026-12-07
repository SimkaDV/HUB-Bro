import type { Order, OrderProblem, OrderStatus } from "@/shared/orders";
import type { Model, UnitStatus, WriteOff } from "@/shared/stock";

// Сверка заказов со складом. Описание — docs/ORDERS.md, раздел 7, и docs/WAREHOUSE.md, раздел 10.
// Чистая функция: на входе заказы и модели, на выходе новые заказы и модели, если что-то поменялось.

const dayMonth = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/**
 * - Заказан / Собран с размером и без резерва → резерв из самой старой поставки (−1 на полке).
 *   Нет джинсы → пометка «Нет на складе» (только у «Заказан»).
 * - Товара (модели) нет на складе → «Товар не выбран»: у заказа из Авито объявление не привязано.
 * - Заказан без размера → «Без размера».
 * - Отменён с резервом → резерв снят, джинса на полку своей поставки (+1).
 * - Отправлен … Возврат на проверке → статус джинсы заказа идёт за статусом заказа (UNIT_FOR ниже).
 *   Возврат / на проверке с товаром и размером, а джинсы нет (продали до учёта) → джинса заводится из самой старой
 *   поставки модели, где был этот размер; полка не трогается.
 * - На складе → джинса на полку своей поставки (+1), запись джинсы убирается.
 * - Брак → джинса уходит из учёта: запись убирается, у модели списание «Брак» с номером заказа, полка не трогается.
 * - Завершён без размера → «Без размера» («Товар не выбран», если модели нет): старый заказ, размер разбирают руками.
 *   Выбрали размер → джинса `sold` (`late`) из самой старой не отменённой поставки модели, где был этот размер, только
 *   ради закупки в аналитике; полка не трогается. Сменили размер — джинса переезжает, убрали — удаляется.
 * - Пометка проблемы снимается у всех, кроме «Заказан» и «Завершён» без размера.
 * - Поменяли или убрали размер у заказа с резервом → старый резерв снят (+1), дальше как обычно.
 * - Поменялся товар (перепривязали объявление) → резерв в старой модели снят, дальше как обычно.
 * Заказы обходим от старых к новым: кто раньше заказал, тому и джинса.
 */
/** Статус джинсы по статусу заказа после отправки. */
const UNIT_FOR: Partial<Record<OrderStatus, UnitStatus>> = {
  sent: "sent",
  inTransit: "sent",
  arrived: "delivered",
  completed: "sold",
  returnTransit: "returnTransit",
  returnCheck: "returnStock",
};

export function syncReserves(orders: Order[], models: Model[]): { orders: Order[]; models: Model[] } | null {
  let nextModels = models;
  let modelsChanged = false;
  let ordersChanged = false;

  const editable = () => {
    if (!modelsChanged) {
      nextModels = structuredClone(models);
      modelsChanged = true;
    }
    return nextModels;
  };

  const findSize = (list: Model[], o: Order) =>
    list.find((m) => m.name === o.product)?.sizes.find((s) => s.size === o.size);

  const problems = new Map<string, OrderProblem | undefined>();
  const byAge = [...orders].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const reservedFor = (o: Order) => (s: Model["sizes"][number]) => s.units.some((u) => u.order === o.id && u.status === "reserve");

  /**
   * Снимает резерв заказа везде, кроме размера `keep` его товара: джинса на полку своей поставки.
   * Ищем во всех моделях — товар у заказа мог смениться (перепривязали объявление).
   */
  const release = (o: Order, keep?: string) => {
    const isStale = (m: Model, s: Model["sizes"][number]) => !(m.name === o.product && s.size === keep) && reservedFor(o)(s);
    if (!nextModels.some((m) => m.sizes.some((s) => isStale(m, s)))) return;
    for (const m of editable()) {
      for (const s of m.sizes.filter((x) => isStale(m, x))) {
        for (const unit of s.units.filter((u) => u.order === o.id && u.status === "reserve")) {
          const row = s.stock.find((x) => x.batchId === unit.batchId);
          if (row) row.qty += 1;
          else s.stock.push({ batchId: unit.batchId, qty: 1 });
        }
        s.units = s.units.filter((u) => !(u.order === o.id && u.status === "reserve"));
      }
    }
  };

  /** Где лежит джинса заказа (в любой модели). */
  const locate = (list: Model[], o: Order) => {
    for (const m of list)
      for (const s of m.sizes) {
        const unit = s.units.find((u) => u.order === o.id);
        if (unit) return { m, s, unit };
      }
    return undefined;
  };

  /** Заказ после отправки: джинса меняет статус, уходит на полку или в брак. */
  const follow = (o: Order) => {
    const target = UNIT_FOR[o.status];
    const found = locate(nextModels, o);

    if (o.status === "returnStock" || o.status === "defect") {
      if (!found) return;
      const { m, s, unit } = locate(editable(), o)!;
      s.units = s.units.filter((u) => u.order !== o.id);
      if (o.status === "returnStock") {
        const row = s.stock.find((x) => x.batchId === unit.batchId);
        if (row) row.qty += 1;
        else s.stock.push({ batchId: unit.batchId, qty: 1 });
      } else if (!m.writeOffs?.some((w) => w.fromReturn === o.id)) {
        const entry: WriteOff = {
          id: `return-${o.id}`,
          size: s.size,
          batchId: unit.batchId,
          qty: 1,
          reason: "defect",
          note: `возврат, заказ №${o.id}`,
          at: o.history[o.history.length - 1]?.at ?? o.createdAt,
          fromReturn: o.id,
        };
        m.writeOffs = [...(m.writeOffs ?? []), entry];
      }
      return;
    }
    if (!target) return;

    if (found) {
      if (found.unit.status !== target) locate(editable(), o)!.unit.status = target;
      return;
    }
    // Джинсы нет. Заводим только у возврата: продали до учёта, а джинса едет к нам. Остальным — нечего двигать.
    if (o.status !== "returnTransit" && o.status !== "returnCheck") return;
    const model = nextModels.find((m) => m.name === o.product);
    if (!model || !o.size || !model.sizes.some((s) => s.size === o.size)) return;
    const batch = oldestBatchWith(model, o.size);
    if (!batch) return;
    findSize(editable(), o)!.units.push({ order: o.id, orderDate: dayMonth(o.createdAt), status: target, batchId: batch.id });
  };

  /** Самая старая не отменённая поставка модели, где был этот размер (для джинсы, заведённой задним числом). */
  const oldestBatchWith = (model: Model, size: string) =>
    model.batches
      .filter((b) => !b.cancelledAt && b.delivered.some((d) => d.size === size && d.qty > 0))
      .sort((a, b) => a.date.localeCompare(b.date))[0];

  /**
   * «Завершён». Обычный (джинса ушла через резерв) — джинса `sold`, как у остальных после отправки.
   * Старый без размера — пометка; выбрали размер — джинса `sold` задним числом (`late`), полка не трогается.
   */
  const completed = (o: Order) => {
    const found = locate(nextModels, o);
    if (found && !found.unit.late) {
      follow(o);
      problems.set(o.id, undefined);
      return;
    }
    const model = nextModels.find((m) => m.name === o.product);
    const fits = found && found.m.name === o.product && found.s.size === o.size;
    if (found && !fits) {
      // Размер убрали или поменяли — заведённая задним числом джинса уходит (полку не трогаем).
      const { s } = locate(editable(), o)!;
      s.units = s.units.filter((u) => u.order !== o.id);
    }
    if (!o.size) {
      problems.set(o.id, model ? "noSize" : "noModel");
      return;
    }
    problems.set(o.id, undefined);
    if (fits || !model || !model.sizes.some((s) => s.size === o.size)) return;
    const batch = oldestBatchWith(model, o.size);
    if (!batch) return; // поставки с таким размером нет — аналитика возьмёт среднюю цену
    findSize(editable(), o)!.units.push({ order: o.id, orderDate: dayMonth(o.createdAt), status: "sold", batchId: batch.id, late: true });
  };

  for (const o of byAge) {
    if (o.status === "completed") {
      completed(o);
      continue;
    }
    if (o.status === "cancelled") {
      release(o);
      problems.set(o.id, undefined);
      continue;
    }
    if (o.status !== "ordered" && o.status !== "packed") {
      // Заказ ушёл дальше (Авито прислал «Едет к покупателю») — пометка проблемы больше не нужна.
      follow(o);
      problems.set(o.id, undefined);
      continue;
    }
    release(o, o.size);
    if (!nextModels.some((m) => m.name === o.product)) {
      // Сначала товар: без модели ни размер выбрать, ни джинсу найти.
      problems.set(o.id, o.status === "ordered" ? "noModel" : undefined);
      continue;
    }
    if (!o.size) {
      problems.set(o.id, o.status === "ordered" ? "noSize" : undefined);
      continue;
    }

    const size = findSize(nextModels, o);
    if (size?.units.some((u) => u.order === o.id)) {
      problems.set(o.id, undefined);
      continue;
    }

    const model = nextModels.find((m) => m.name === o.product);
    const batchDate = (id: string) => model?.batches.find((b) => b.id === id)?.date ?? "";
    const oldest = size?.stock.filter((x) => x.qty > 0).sort((a, b) => batchDate(a.batchId).localeCompare(batchDate(b.batchId)))[0];
    if (!oldest) {
      problems.set(o.id, o.status === "ordered" ? "noStock" : undefined);
      continue;
    }

    const s = findSize(editable(), o)!;
    s.stock = s.stock
      .map((x) => (x.batchId === oldest.batchId ? { ...x, qty: x.qty - 1 } : x))
      .filter((x) => x.qty > 0);
    s.units.push({ order: o.id, orderDate: dayMonth(o.createdAt), status: "reserve", batchId: oldest.batchId });
    problems.set(o.id, undefined);
  }

  const nextOrders = orders.map((o) => {
    if (!problems.has(o.id) || problems.get(o.id) === o.problem) return o;
    ordersChanged = true;
    const { problem: _, ...rest } = o;
    const problem = problems.get(o.id);
    return problem ? { ...rest, problem } : rest;
  });

  if (!modelsChanged && !ordersChanged) return null;
  return { orders: ordersChanged ? nextOrders : orders, models: nextModels };
}

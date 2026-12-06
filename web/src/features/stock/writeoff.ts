import { newId } from "@/shared/lib/id";
import type { Model, WriteOff, WriteOffReason } from "@/shared/stock";

// Списание со склада. Описание — docs/WAREHOUSE.md, раздел 10 «Списание».

export const WRITE_OFF_REASONS: { id: WriteOffReason; label: string }[] = [
  { id: "mistake", label: "Ошибочно добавили" },
  { id: "defect", label: "Брак" },
  { id: "lost", label: "Потеря" },
  { id: "other", label: "Другое" },
];

export const reasonLabel = (w: WriteOff) =>
  w.reason === "other" ? (w.note ?? "Другое") : WRITE_OFF_REASONS.find((r) => r.id === w.reason)!.label + (w.note ? ` — ${w.note}` : "");

/** Из чего можно списать в размере: по поставкам — на полке и в резерве. */
export function writeOffSources(model: Model, size: string) {
  const s = model.sizes.find((x) => x.size === size);
  if (!s) return [];
  return model.batches
    .filter((b) => !b.cancelledAt)
    .map((b) => ({
      batch: b,
      shelf: s.stock.find((x) => x.batchId === b.id)?.qty ?? 0,
      // Резервы с самых новых заказов: старые заказы теряют резерв последними.
      reserves: s.units
        .filter((u) => u.batchId === b.id && u.status === "reserve")
        .map((u) => u.order)
        .reverse(),
    }))
    .filter((x) => x.shelf + x.reserves.length > 0);
}

/** Какие заказы потеряют резерв, если списать qty штук этой поставки. */
export function ordersLosingReserve(model: Model, size: string, batchId: string, qty: number) {
  const src = writeOffSources(model, size).find((x) => x.batch.id === batchId);
  if (!src) return [];
  return src.reserves.slice(0, Math.max(0, qty - src.shelf));
}

export function writeOffProblem(qty: number, max: number, reason: WriteOffReason | null, note: string): string | null {
  if (!Number.isInteger(qty) || qty < 1) return "Сколько штук списать?";
  if (qty > max) return `В этой поставке только ${max} шт.`;
  if (!reason) return "Выберите причину";
  if (reason === "other" && !note.trim()) return "Напишите причину";
  return null;
}

/**
 * Списать: сначала с полки, не хватило — снимаем резервы этой поставки (заказ без резерва сверка пометит
 * «Нет на складе», ведь полка уже пустая).
 */
export function applyWriteOff(
  models: Model[],
  modelId: string,
  input: { size: string; batchId: string; qty: number; reason: WriteOffReason; note: string },
  now = new Date().toISOString(),
): Model[] {
  return models.map((m) => {
    if (m.id !== modelId) return m;
    const orders = ordersLosingReserve(m, input.size, input.batchId, input.qty);
    const sizes = m.sizes.map((s) => {
      if (s.size !== input.size) return s;
      return {
        ...s,
        stock: s.stock
          .map((x) => (x.batchId === input.batchId ? { ...x, qty: Math.max(0, x.qty - input.qty) } : x))
          .filter((x) => x.qty > 0),
        units: s.units.filter((u) => !(u.status === "reserve" && orders.includes(u.order))),
      };
    });
    const note = input.note.trim();
    const entry: WriteOff = {
      id: newId(),
      size: input.size,
      batchId: input.batchId,
      qty: input.qty,
      reason: input.reason,
      ...(note ? { note } : {}),
      at: now,
      ...(orders.length ? { orders } : {}),
    };
    return { ...m, sizes, writeOffs: [...(m.writeOffs ?? []), entry] };
  });
}

/** Отменить списание: штуки на полку той же поставки, запись остаётся с отметкой. */
export function cancelWriteOff(models: Model[], modelId: string, writeOffId: string, note: string, now = new Date().toISOString()) {
  return models.map((m) => {
    const w = m.writeOffs?.find((x) => x.id === writeOffId);
    // Брак из возврата не отменяется: заказ уже закрыт «Брак».
    if (m.id !== modelId || !w || w.cancelledAt || w.fromReturn || !note.trim()) return m;
    const has = m.sizes.some((s) => s.size === w.size);
    const sizes = has ? m.sizes : [...m.sizes, { size: w.size, stock: [], units: [] }];
    return {
      ...m,
      sizes: sizes.map((s) => {
        if (s.size !== w.size) return s;
        const row = s.stock.find((x) => x.batchId === w.batchId);
        return {
          ...s,
          stock: row
            ? s.stock.map((x) => (x.batchId === w.batchId ? { ...x, qty: x.qty + w.qty } : x))
            : [...s.stock, { batchId: w.batchId, qty: w.qty }],
        };
      }),
      writeOffs: m.writeOffs!.map((x) => (x.id === writeOffId ? { ...x, cancelledAt: now, cancelNote: note.trim() } : x)),
    };
  });
}

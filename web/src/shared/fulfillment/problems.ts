import type { Order } from "@/shared/orders";
import type { Model } from "@/shared/stock";

// Подсказка, как решить проблему заказа. Описание — docs/ORDERS.md, раздел 6.

export function problemHint(o: Order, models: Model[]): string {
  const model = models.find((m) => m.name === o.product);
  if (!model && o.itemId) return "Объявление не привязано к товару склада —";
  if (!model) return `Модели «${o.product}» нет на складе — заведите её в настройках склада`;
  if (o.problem === "noSize") return "Выберите размер из чата с покупателем";
  const units = model.sizes.find((s) => s.size === o.size)?.units ?? [];
  const toCheck = units.find((u) => u.status === "returnStock");
  if (toCheck) return `Есть возврат на разбор: заказ №${toCheck.order} — на складе нажмите «На полку»`;
  const coming = units.find((u) => u.status === "returnTransit");
  if (coming) return `Едет возврат: заказ №${coming.order} — дождитесь или докупите ${o.size}`;
  return `Докупить: ${o.product}, ${o.size}`;
}

/**
 * Старый заказ с пометкой: уже «Завершён», а размера нет (или товар не выбран). В очередь не идёт, разбирается
 * в «Проблемах» отдельным свёрнутым блоком «Старые без размера». ORDERS.md, раздел 6.
 */
export const isOldProblem = (o: Order) => o.status === "completed" && o.problem !== undefined;

import { useState } from "react";
import { Button } from "@/shared/ui";
import { closeOldReturnsNow, isOldReturn, useOrders } from "@/shared/orders";
import type { ChangeSettings } from "../store";
import styles from "./OldReturnsCard.module.css";

/**
 * Разовое действие в настройках склада: закрыть старые возвраты без размера (заказаны до запуска склада) как
 * «На складе», без движения склада. Видна, только пока такие заказы есть. WAREHOUSE.md, раздел 9.
 */
export function OldReturnsCard({ change }: { change: ChangeSettings }) {
  const count = useOrders().filter(isOldReturn).length;
  const [asking, setAsking] = useState(false);
  if (count === 0) return null;

  return (
    <div className={styles.card}>
      <p>
        <b>Старые возвраты без размера: {count}</b>
        <small>
          Заказаны до 18.11.2026, до запуска склада: размера нет, джинсы на складе у них нет. Закрыть разом как «На
          складе» — склад при этом не изменится.
        </small>
      </p>
      {asking ? (
        <span className={styles.actions}>
          <Button
            onClick={() => {
              closeOldReturnsNow();
              change(`Заказы: закрыто старых возвратов без размера — ${count}, «На складе» без движения склада`, () => ({}));
              setAsking(false);
            }}
          >
            Закрыть {count}
          </Button>
          <Button variant="secondary" onClick={() => setAsking(false)}>
            Отмена
          </Button>
        </span>
      ) : (
        <Button variant="secondary" onClick={() => setAsking(true)}>
          Закрыть старые возвраты…
        </Button>
      )}
    </div>
  );
}

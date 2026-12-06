import { useState } from "react";
import { Button, Collapse, StatusBadge } from "@/shared/ui";
import type { ReturnVerdict } from "@/shared/orders";
import { formatRub, UNIT_STATUS } from "@/shared/stock";
import type { Batch, Unit } from "@/shared/stock";
import styles from "./UnitRow.module.css";

type Props = {
  unit: Unit;
  batch: Batch;
  modelName: string;
  size: string;
  /** Разобрать возврат (только у «Возврат на складе»): меняет заказ, склад двигает сверка. */
  onSettle?: (verdict: ReturnVerdict) => void;
};

const VERDICT: Record<ReturnVerdict, { button: string; ask: string }> = {
  returnStock: { button: "На полку", ask: "Целая — на полку своей поставки? Заказ закроется «На складе»." },
  defect: { button: "Брак", ask: "Списать как брак? Заказ закроется «Брак», на полку джинса не вернётся." },
};

/** Джинса с заказом; раскрывается в подробности. */
export function UnitRow({ unit, batch, modelName, size, onSettle }: Props) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<ReturnVerdict | null>(null);
  const status = UNIT_STATUS[unit.status];

  return (
    <div className={styles.unit}>
      <button type="button" className={styles.row} aria-expanded={open} onClick={() => setOpen(!open)}>
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
        <span>заказ №{unit.order}</span>
        <span className={styles.secondary}>{status.hint ?? `«${batch.name}»`}</span>
      </button>
      {onSettle && unit.status === "returnStock" && (
        <div className={styles.settle}>
          {asking ? (
            <>
              <span>{VERDICT[asking].ask}</span>
              <Button
                onClick={() => {
                  onSettle(asking);
                  setAsking(null);
                }}
              >
                {VERDICT[asking].button}
              </Button>
              <Button variant="secondary" className={styles.soft} onClick={() => setAsking(null)}>
                Отмена
              </Button>
            </>
          ) : (
            (["returnStock", "defect"] as const).map((v) => (
              <Button key={v} variant="secondary" className={styles.soft} onClick={() => setAsking(v)}>
                {VERDICT[v].button}
              </Button>
            ))
          )}
        </div>
      )}
      <Collapse open={open}>
        <dl className={styles.info}>
          <dt>Товар</dt>
          <dd>
            {modelName}, {size}
          </dd>
          <dt>Заказ</dt>
          <dd>
            №{unit.order} от {unit.orderDate}
          </dd>
          {unit.pickupPoint && (
            <>
              <dt>ПВЗ</dt>
              <dd>{unit.pickupPoint}</dd>
            </>
          )}
          <dt>Партия</dt>
          <dd>
            «{batch.name}» · {batch.from}
          </dd>
          <dt>Закупка</dt>
          <dd>{formatRub(batch.price)}</dd>
        </dl>
      </Collapse>
    </div>
  );
}

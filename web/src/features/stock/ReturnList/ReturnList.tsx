import { useState } from "react";
import { Link } from "react-router-dom";
import { chatUrl, formatOrderId, SERVICE_LABEL, settleReturn, useOrders, type Order, type ReturnVerdict } from "@/shared/orders";
import { compareSizes, type Batch, type Model, type Unit } from "@/shared/stock";
import { Button, Collapse, FilterChip, StatusBadge } from "@/shared/ui";
import styles from "./ReturnList.module.css";

/** Возврат на складе: джинса в «Возврат на складе» (приехал) или «Возврат едет», и её заказ. */
type Row = { unit: Unit; model: Model; size: string; batch?: Batch; order?: Order; arrived: boolean };

/** Выбор чипов: пустой набор в группе — «все». Внутри группы ИЛИ, между группами И. */
type Filter = { products: string[]; sizes: string[] };
const NO_FILTER: Filter = { products: [], sizes: [] };

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const pass = (list: string[], v: string) => list.length === 0 || list.includes(v);

const VERDICT: Record<ReturnVerdict, { button: string; ask: string }> = {
  returnStock: { button: "На полку", ask: "Целая — на полку своей поставки?" },
  defect: { button: "Брак", ask: "Списать как брак? На полку не вернётся." },
};

function returnRows(models: Model[], orders: Order[]): Row[] {
  const byId = new Map(orders.map((o) => [o.id, o]));
  const rows: Row[] = [];
  for (const model of models)
    for (const s of model.sizes)
      for (const unit of s.units) {
        if (unit.status !== "returnStock" && unit.status !== "returnTransit") continue;
        rows.push({
          unit,
          model,
          size: s.size,
          batch: model.batches.find((b) => b.id === unit.batchId),
          order: byId.get(unit.order),
          arrived: unit.status === "returnStock",
        });
      }
  return rows;
}

/**
 * «Показать возвраты» на остатках: все возвраты разом, разбор «На полку» / «Брак» и «Всё на полку».
 * Приехавшие сверху, едущие — серым ниже, без кнопок. Есть что разбирать — карточка красная. WAREHOUSE.md, раздел 6.
 */
export function ReturnList({ models }: { models: Model[] }) {
  const orders = useOrders();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [askAll, setAskAll] = useState(false);
  const rows = returnRows(models, orders);
  if (rows.length === 0) return null;

  const arrivedCount = rows.filter((r) => r.arrived).length;
  const transitCount = rows.length - arrivedCount;
  const products = models.map((m) => m.name).filter((n) => rows.some((r) => r.model.name === n));
  const sizes = [...new Set(rows.map((r) => r.size))].sort(compareSizes);
  const visible = rows.filter((r) => pass(filter.products, r.model.name) && pass(filter.sizes, r.size));
  const arrived = visible.filter((r) => r.arrived);
  const transit = visible.filter((r) => !r.arrived);
  const all = !filter.products.length && !filter.sizes.length;

  const group = (caption: string, key: keyof Filter, values: string[], of: (r: Row) => string) => (
    <span role="group" aria-label={caption} className={styles.group}>
      {values.map((v) => (
        <FilterChip
          key={v}
          label={v}
          count={rows.filter((r) => of(r) === v).length}
          selected={filter[key].includes(v)}
          onClick={() => {
            setFilter({ ...filter, [key]: toggle(filter[key], v) });
            setAskAll(false);
          }}
        />
      ))}
    </span>
  );

  const summary = [arrivedCount && `${arrivedCount} разобрать`, transitCount && `${transitCount} едет`].filter(Boolean).join(" · ");

  return (
    <section className={`${styles.card} ${arrivedCount ? "" : styles.calm}`} id="returns">
      <button type="button" className={styles.head} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          ↩ {open ? "Скрыть возвраты" : "Показать возвраты"} <span className={styles.count}>{summary}</span>
        </span>
        <span className={`${styles.chevron} ${open ? styles.up : ""}`} aria-hidden>
          ▾
        </span>
      </button>
      <Collapse open={open}>
        <div className={styles.filter}>
          <FilterChip
            label="Показать все"
            count={rows.length}
            selected={all}
            onClick={() => {
              setFilter(NO_FILTER);
              setAskAll(false);
            }}
          />
          {products.length > 1 && group("Товар", "products", products, (r) => r.model.name)}
          {group("Размер", "sizes", sizes, (r) => r.size)}
        </div>
        <ul className={styles.list}>
          {visible.length === 0 && <li className={styles.row}>Под эти фильтры возвратов нет</li>}
          {arrived.map((r) => (
            <ReturnRow key={r.unit.order} row={r} />
          ))}
          {arrived.length > 1 && (
            <li className={styles.bulk}>
              {askAll ? (
                <>
                  <span>Положить {arrived.length} шт. на полку своих поставок? Заказы закроются «На складе».</span>
                  <Button
                    onClick={() => {
                      settleReturn(
                        arrived.map((r) => r.unit.order),
                        "returnStock",
                      );
                      setAskAll(false);
                    }}
                  >
                    На полку {arrived.length}
                  </Button>
                  <Button variant="secondary" className={styles.soft} onClick={() => setAskAll(false)}>
                    Отмена
                  </Button>
                </>
              ) : (
                <Button onClick={() => setAskAll(true)}>Всё на полку ({arrived.length})</Button>
              )}
            </li>
          )}
          {transit.length > 0 && <li className={styles.caption}>Едут к нам — разобрать, когда приедут</li>}
          {transit.map((r) => (
            <ReturnRow key={r.unit.order} row={r} />
          ))}
        </ul>
      </Collapse>
    </section>
  );
}

function ReturnRow({ row }: { row: Row }) {
  const [asking, setAsking] = useState<ReturnVerdict | null>(null);
  const { unit, model, size, batch, order, arrived } = row;

  return (
    <li className={`${styles.row} ${arrived ? "" : styles.transit}`}>
      <div className={styles.main}>
        <span className={styles.title}>
          {model.name}
          <span className={styles.size}>{size}</span>
        </span>
        <span className={styles.meta}>
          №&nbsp;{formatOrderId(unit.order)}
          {order && ` · ${SERVICE_LABEL[order.service]}`}
          {batch && ` · «${batch.name}»`} ·{" "}
          <Link className={styles.link} to={`/orders?order=${unit.order}`}>
            к заказу →
          </Link>
          {order?.chatId && (
            <>
              {" · "}
              <a className={styles.link} href={chatUrl(order.chatId)} target="_blank" rel="noreferrer">
                чат ↗
              </a>
            </>
          )}
        </span>
        {asking && <span className={styles.ask}>{VERDICT[asking].ask}</span>}
      </div>
      {arrived ? (
        <div className={styles.actions}>
          {asking ? (
            <>
              <Button
                onClick={() => {
                  settleReturn(unit.order, asking);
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
      ) : (
        <StatusBadge tone="neutral">Возврат едет</StatusBadge>
      )}
    </li>
  );
}

import { useState } from "react";
import { Link } from "react-router-dom";
import { chatUrl, formatOrderId, PROBLEM_LABEL, SERVICE_LABEL, SERVICES, setOrderSize, type Order, type OrderProblem } from "@/shared/orders";
import { visibleSizes, type Model } from "@/shared/stock";
import { Button, Collapse, FilterChip, StatusBadge } from "@/shared/ui";
import { problemHint } from "../problems";
import styles from "./ProblemList.module.css";

type Props = {
  orders: Order[];
  models: Model[];
  open: boolean;
  onToggle: () => void;
};

const PROBLEM_ORDER = Object.keys(PROBLEM_LABEL) as OrderProblem[];

/** Выбор чипов: пустой набор в группе — «все». Внутри группы ИЛИ, между группами И. */
type Filter = { problems: string[]; services: string[]; products: string[] };
const NO_FILTER: Filter = { problems: [], services: [], products: [] };

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const pass = (list: string[], v: string | undefined) => list.length === 0 || (v !== undefined && list.includes(v));

/**
 * «Показать проблемы»: заказы, которые не попадают в очередь, и что с ними сделать.
 * Один и тот же на комплектации и пульте. Описание — docs/PICKING.md, раздел 7.
 */
export function ProblemList({ orders, models, open, onToggle }: Props) {
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  if (orders.length === 0) return null;

  const count = (key: (o: Order) => string | undefined, v: string) => orders.filter((o) => key(o) === v).length;
  const problems = PROBLEM_ORDER.filter((p) => orders.some((o) => o.problem === p));
  const services = SERVICES.map((s) => s.id).filter((s) => orders.some((o) => o.service === s));
  // Товары — в порядке склада, неизвестные складу — в конце.
  const known = models.map((m) => m.name).filter((n) => orders.some((o) => o.product === n));
  const products = [...known, ...[...new Set(orders.map((o) => o.product))].filter((n) => !known.includes(n))];
  const visible = orders.filter(
    (o) => pass(filter.problems, o.problem) && pass(filter.services, o.service) && pass(filter.products, o.product),
  );
  const all = !filter.problems.length && !filter.services.length && !filter.products.length;

  const group = (caption: string, key: keyof Filter, values: string[], label: (v: string) => string, of: (o: Order) => string | undefined) => (
    <div className={styles.filterRow}>
      <span className={styles.caption}>{caption}</span>
      <div className={styles.sizes} role="group" aria-label={caption}>
        {values.map((v) => (
          <FilterChip
            key={v}
            label={label(v)}
            count={count(of, v)}
            selected={filter[key].includes(v)}
            onClick={() => setFilter({ ...filter, [key]: toggle(filter[key], v) })}
          />
        ))}
      </div>
    </div>
  );

  return (
    <section className={styles.card} id="problems">
      <button type="button" className={styles.head} aria-expanded={open} onClick={onToggle}>
        <span>
          ⚠ {open ? "Скрыть проблемы" : "Показать проблемы"} <span className={styles.count}>{orders.length}</span>
        </span>
        <span className={`${styles.chevron} ${open ? styles.up : ""}`} aria-hidden>
          ▾
        </span>
      </button>
      <Collapse open={open}>
        <div className={styles.filter}>
          <div className={styles.sizes}>
            <FilterChip label="Показать все" count={orders.length} selected={all} onClick={() => setFilter(NO_FILTER)} />
          </div>
          {group("Проблема", "problems", problems, (v) => PROBLEM_LABEL[v as OrderProblem], (o) => o.problem)}
          {group("Служба", "services", services, (v) => SERVICE_LABEL[v as Order["service"]], (o) => o.service)}
          {group("Товар", "products", products, (v) => v, (o) => o.product)}
        </div>
        <ul className={styles.list}>
          {visible.length === 0 && <li className={styles.row}>Под эти фильтры проблем нет</li>}
          {visible.map((o) => (
            <li key={o.id} className={styles.row}>
              <div className={styles.main}>
                <span className={styles.title}>
                  {o.product}
                  {o.size && <span className={styles.size}>{o.size}</span>}
                </span>
                <span className={styles.meta}>
                  №&nbsp;{formatOrderId(o.id)} · {SERVICE_LABEL[o.service]} ·{" "}
                  <Link className={styles.chat} to={`/orders?order=${o.id}`}>
                    к заказу →
                  </Link>
                  {o.chatId && (
                    <>
                      {" · "}
                      <a className={styles.chat} href={chatUrl(o.chatId)} target="_blank" rel="noreferrer">
                        чат ↗
                      </a>
                    </>
                  )}
                </span>
                <span className={styles.hint}>
                  → {problemHint(o, models)}
                  {o.problem === "noModel" && o.itemId && (
                    <>
                      {" "}
                      <Link className={styles.chat} to={`/listings?q=${o.itemId}`}>
                        выбрать товар →
                      </Link>
                    </>
                  )}
                </span>
                {o.problem === "noSize" && <SizePicker order={o} models={models} />}
              </div>
              {o.problem && <StatusBadge tone="danger">⚠ {PROBLEM_LABEL[o.problem]}</StatusBadge>}
            </li>
          ))}
        </ul>
      </Collapse>
    </section>
  );
}

/** Размер руками, пока нет бота Гришки: размеры модели со склада, рядом — сколько на полке. Клик выбирает, кнопка сохраняет. */
function SizePicker({ order, models }: { order: Order; models: Model[] }) {
  const [picked, setPicked] = useState<string | null>(null);
  const model = models.find((m) => m.name === order.product);
  if (!model) return null;
  return (
    <>
      <div className={styles.sizes}>
        {visibleSizes(model).map((s) => (
          <FilterChip
            key={s.size}
            label={s.size}
            count={s.stock.reduce((sum, b) => sum + b.qty, 0)}
            selected={picked === s.size}
            onClick={() => setPicked(picked === s.size ? null : s.size)}
          />
        ))}
      </div>
      {picked && (
        <div className={styles.sizes}>
          <Button onClick={() => setOrderSize(order.id, picked)}>Поставить {picked}</Button>
          <Button variant="secondary" onClick={() => setPicked(null)}>
            Отмена
          </Button>
        </div>
      )}
    </>
  );
}

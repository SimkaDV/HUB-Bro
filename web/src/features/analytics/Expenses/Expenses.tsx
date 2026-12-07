import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  addMonths,
  autoStep,
  buckets,
  buyoutsIn,
  byCategory,
  CATEGORY_LABEL,
  change,
  commissionCheck,
  commissionDays,
  deleteExpense,
  economics,
  expenseRows,
  monthOf,
  NOT_IN_PROFIT,
  recurringMonthly,
  restoreExpense,
  stepEnd,
  today,
  useAdStats,
  useAnalyticsSettings,
  useExpenses,
  type ExpenseCategory,
  type ExpenseRow,
  type Period,
  type Step,
} from "@/shared/analytics";
import { useListings } from "@/shared/listings";
import { useOrders } from "@/shared/orders";
import { useStock } from "@/shared/stock";
import { Button, Card, FilterChip, Input } from "@/shared/ui";
import { CATEGORY_COLOR, CATEGORY_ORDER } from "../categoryColors";
import { DonutChart } from "../DonutChart/DonutChart";
import { ExpenseForm } from "../ExpenseForm/ExpenseForm";
import { bucketLabel, money, monthLabel, percent, shortDay } from "../format";
import { PeriodControls, resolvePeriod, type AnalyticsPeriod, type PeriodChange } from "../PeriodControls/PeriodControls";
import { RecurringList } from "../RecurringList/RecurringList";
import { StackedBars, type StackBar } from "../StackedBars/StackedBars";
import styles from "./Expenses.module.css";

// Экран «Расходы» — docs/ANALYTICS.md, раздел 8. Все цифры — из shared/analytics, здесь только раскладка.

const SOURCE_LABEL: Record<ExpenseRow["source"], string> = {
  manual: "вручную",
  recurring: "каждый месяц",
  avito: "Авито",
  orders: "Авито",
  stock: "склад",
};

const PAGE = 40;

type Props = { state: AnalyticsPeriod; onChange: PeriodChange };
type Toast = { id: number; text: string; undo?: () => void };

/** % к прошлому: рост расходов — плохо (красный). */
function delta(cur: number, prev: number) {
  const c = change(cur, prev);
  if (c === null) return null;
  const pct = Math.round(c * 100);
  return { text: pct === 0 ? "0%" : `${pct > 0 ? "▲ +" : "▼ −"}${Math.abs(pct)}%`, cls: pct > 0 ? styles.bad : pct < 0 ? styles.good : styles.flat };
}

export function Expenses({ state, onChange }: Props) {
  const navigate = useNavigate();
  const orders = useOrders();
  const { models } = useStock();
  const { listings } = useListings();
  const adStats = useAdStats();
  const expenses = useExpenses();
  const settings = useAnalyticsSettings();
  const on = today();

  const [selected, setSelected] = useState<Set<ExpenseCategory>>(new Set());
  const [view, setView] = useState<"period" | "months">("period");
  const [search, setSearch] = useState("");
  const [showDeleted, setShowDeleted] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [form, setForm] = useState<null | "once" | "monthly">(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const { withPurchases, kind } = state;
  const { period, current, previous, compareText } = resolvePeriod(state, on);

  const eco = useMemo(
    () => economics({ orders, models, listings, ads: adStats.ads, settings }),
    [orders, models, listings, adStats.ads, settings],
  );
  const commission = useMemo(() => commissionDays(eco.rows), [eco]);
  const rowsFor = (p: Period) => expenseRows({ expenses, ads: adStats.ads, models, commission }, p, on);

  // Закупки — по переключателю (общему с плиткой «Обзора»); категории — по выбору в легенде.
  const byPurchases = (rows: ExpenseRow[]) => (withPurchases ? rows : rows.filter((r) => r.category !== "purchases"));
  const byChosen = (rows: ExpenseRow[]) => (selected.size ? rows.filter((r) => selected.has(r.category)) : rows);
  const sum = (rows: ExpenseRow[]) => rows.reduce((n, r) => n + r.amount, 0);

  const curAll = byPurchases(rowsFor(current));
  const prevAll = byPurchases(rowsFor(previous));
  const cur = byChosen(curAll);
  const prev = byChosen(prevAll);
  const total = sum(cur);
  const totalDelta = delta(total, sum(prev));
  const buyouts = buyoutsIn(orders, current).length;
  // На пару — без накоплений: это отложенные деньги, а не цена продажи.
  const perPair = sum(cur.filter((r) => r.category !== "savings"));
  const monthly = recurringMonthly(expenses.recurring, monthOf(on));

  const curCats = byCategory(curAll);
  const prevCats = byCategory(prevAll);
  const allTotal = sum(curAll);
  const legend = CATEGORY_ORDER.filter((c) => (curCats.get(c) ?? 0) > 0 || (prevCats.get(c) ?? 0) > 0);
  const toggle = (c: ExpenseCategory) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });

  // Столбики: шаг как в «Обзоре» (неделя — дни, месяц — недели, свой — сам) или последние 6 месяцев.
  const months = view === "months" || kind === "day";
  const step: Step = months ? "month" : kind === "month" ? "week" : kind === "custom" ? autoStep(period) : "day";
  const range: Period = months ? { from: `${addMonths(monthOf(on), -5)}-01`, to: stepEnd(on, "month") } : period;
  const bars: StackBar[] = useMemo(() => {
    const rows = byChosen(byPurchases(rowsFor(range)));
    const list = buckets(range, step);
    return list.map((b) => {
      const cats = byCategory(rows.filter((r) => r.date >= b.from && r.date <= b.to));
      return {
        label: bucketLabel(b, step),
        done: b.to < on,
        future: b.from > on,
        parts: CATEGORY_ORDER.map((c) => ({ key: c, label: CATEGORY_LABEL[c], value: cats.get(c) ?? 0, color: CATEGORY_COLOR[c] })),
      };
    });
  }, [range.from, range.to, step, months, expenses, adStats.ads, models, commission, withPurchases, selected, on]);

  // Список операций: поиск по комментарию и категории; удалённые ручные — по желанию, серым.
  const q = search.trim().toLowerCase();
  const matches = (r: ExpenseRow) => !q || `${CATEGORY_LABEL[r.category]} ${r.note ?? ""} ${SOURCE_LABEL[r.source]}`.toLowerCase().includes(q);
  const listRows = cur.filter(matches);
  const deleted = expenses.expenses.filter(
    (e) => e.deletedAt && e.date >= current.from && e.date <= current.to && (!selected.size || selected.has(e.category)),
  );
  const spreadOf = new Map(expenses.expenses.filter((e) => (e.spreadMonths ?? 1) > 1).map((e) => [e.id, e.spreadMonths!]));

  // Предупреждения: реклама не загружена, комиссия не сходится с Авито.
  const adsLoaded = adStats.ads.some((a) => a.date >= current.from && a.date <= current.to);
  const check = commissionCheck(eco, adStats.commission, current);
  const commissionOff = check.diff != null && Math.abs(check.diff) >= 1;

  const showToast = (text: string, undo?: () => void) => setToast({ id: Date.now(), text, undo });
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast((x) => (x?.id === toast.id ? null : x)), 6000);
    return () => window.clearTimeout(t);
  }, [toast]);
  useEffect(() => setLimit(PAGE), [current.from, current.to, search, selected, withPurchases]);

  const remove = (id: string, label: string) => {
    deleteExpense(id);
    showToast(`Удалено: ${label}`, () => restoreExpense(id));
  };

  return (
    <>
      <PeriodControls
        state={state}
        onChange={onChange}
        actions={
          <Button className={styles.add} onClick={() => setForm("once")} aria-label="Добавить расход">
            <span aria-hidden="true">+</span>
            <span className={styles.addText}>Расход</span>
          </Button>
        }
      />

      {(!adsLoaded || commissionOff) && (
        <div className={styles.warnings}>
          {!adsLoaded && <p className={styles.warning}>Траты на рекламу из Авито за этот период не загружены — расходы выглядят меньше, чем есть.</p>}
          {commissionOff && (
            <p className={styles.warning}>
              Комиссия по заказам {money(check.ours)} не сходится с Авито {money(check.avito!)} (разница {money(Math.abs(check.diff!))}).
            </p>
          )}
        </div>
      )}

      <div className={styles.toolbar}>
        <span className={styles.switch} role="group" aria-label="Закупки в расходах">
          <button type="button" aria-pressed={withPurchases} onClick={() => onChange((s) => ({ ...s, withPurchases: true }))}>
            С закупками
          </button>
          <button type="button" aria-pressed={!withPurchases} onClick={() => onChange((s) => ({ ...s, withPurchases: false }))}>
            Без закупок
          </button>
        </span>
        {selected.size > 0 && (
          <>
            {[...selected].map((c) => (
              <FilterChip key={c} label={`${CATEGORY_LABEL[c]} ✕`} selected onClick={() => toggle(c)} />
            ))}
            <FilterChip label="Все категории" selected={false} onClick={() => setSelected(new Set())} />
          </>
        )}
      </div>

      <div className={styles.stats}>
        <Card className={styles.stat}>
          <span className={styles.muted}>{selected.size ? [...selected].map((c) => CATEGORY_LABEL[c]).join(", ") : "Расходы за период"}</span>
          <span className={styles.statRow}>
            <b className={styles.big}>{cur.length ? money(total) : "—"}</b>
            {totalDelta && <span className={totalDelta.cls}>{totalDelta.text}</span>}
          </span>
          <span className={styles.muted}>сравниваем с {compareText}</span>
        </Card>
        <Card className={styles.stat}>
          <span className={styles.muted}>На одну проданную пару</span>
          <b className={styles.big}>{buyouts && perPair ? money(perPair / buyouts) : "—"}</b>
          <span className={styles.muted}>{buyouts ? `выкупов: ${buyouts} · без накоплений` : "выкупов за период нет"}</span>
        </Card>
        <Card className={styles.stat}>
          <span className={styles.muted}>Постоянные в месяц</span>
          <b className={styles.big}>{monthly ? money(monthly) : "—"}</b>
          <span className={styles.muted}>{monthLabel(monthOf(on))}</span>
        </Card>
      </div>
      <p className={styles.footnote}>
        Здесь всё: реклама, комиссия Авито, брак и списания, ручные и постоянные
        {withPurchases ? ", закупки" : ""}. На плитке «Расходы» в «Обзоре» — без рекламы и комиссии: они уже вычтены в прибыли пары.
        Закупки и накопления в прибыль не входят.
      </p>

      <div className={styles.charts}>
        <Card className={styles.chartCard}>
          <h2 className={styles.h2}>По категориям</h2>
          {allTotal > 0 ? (
            <div className={styles.donutRow}>
              <DonutChart
                slices={legend.map((c) => ({ key: c, label: CATEGORY_LABEL[c], value: curCats.get(c) ?? 0, color: CATEGORY_COLOR[c] }))}
                total={money(allTotal)}
                caption="всего"
                format={money}
              />
              <ul className={styles.legend}>
                {legend.map((c) => {
                  const v = curCats.get(c) ?? 0;
                  const d = delta(v, prevCats.get(c) ?? 0);
                  const chosen = selected.has(c);
                  return (
                    <li key={c}>
                      <button
                        type="button"
                        className={[styles.legendItem, chosen ? styles.legendOn : "", selected.size && !chosen ? styles.legendDim : ""].join(" ")}
                        onClick={() => toggle(c)}
                        aria-pressed={chosen}
                      >
                        <i style={{ background: CATEGORY_COLOR[c] }} aria-hidden="true" />
                        <span className={styles.legendName}>
                          {CATEGORY_LABEL[c]}
                          {NOT_IN_PROFIT.has(c) && <small> · не в прибыли</small>}
                        </span>
                        <span className={styles.legendValue}>{money(v)}</span>
                        <span className={styles.legendShare}>{allTotal ? percent(v / allTotal) : ""}</span>
                        <span className={[styles.legendDelta, d?.cls ?? styles.flat].join(" ")}>{d?.text ?? "—"}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <p className={styles.muted}>Расходов за период нет.</p>
          )}
        </Card>

        <Card className={styles.chartCard}>
          <div className={styles.chartHead}>
            <h2 className={styles.h2}>Динамика</h2>
            <span className={styles.switch} role="group" aria-label="Вид динамики">
              <button type="button" aria-pressed={!months} disabled={kind === "day"} onClick={() => setView("period")}>
                За период
              </button>
              <button type="button" aria-pressed={months} onClick={() => setView("months")}>
                6 месяцев
              </button>
            </span>
          </div>
          <StackedBars bars={bars} format={money} />
        </Card>
      </div>

      <Card className={styles.listCard}>
        <div className={styles.listHead}>
          <h2 className={styles.h2}>Операции</h2>
          <Input className={styles.search} type="search" placeholder="Поиск по комментарию" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Поиск" />
        </div>
        {listRows.length === 0 ? (
          <p className={styles.muted}>{q ? "Ничего не нашли." : "За период операций нет."}</p>
        ) : (
          <ul className={styles.list}>
            {listRows.slice(0, limit).map((r, i) => {
              const toStock = r.source === "stock";
              const spread = r.source === "manual" && r.ref ? spreadOf.get(r.ref) : undefined;
              const note =
                r.note ??
                (r.category === "ads" ? "реклама за день" : r.category === "commission" ? "комиссия по выкупам за день" : "");
              const content = (
                <>
                  <span className={styles.date}>{shortDay(r.date)}</span>
                  <span className={styles.cat}>
                    <i style={{ background: CATEGORY_COLOR[r.category] }} aria-hidden="true" />
                    {CATEGORY_LABEL[r.category]}
                  </span>
                  <span className={styles.note}>
                    {note}
                    {spread && <small> · доля, размазано на {spread} мес.</small>}
                  </span>
                  <span className={styles.source}>{SOURCE_LABEL[r.source]}</span>
                  <b className={styles.sum}>{money(r.amount)}</b>
                </>
              );
              return (
                <li key={`${r.source}-${r.ref ?? r.category}-${r.date}-${i}`} className={styles.row}>
                  {toStock ? (
                    <button type="button" className={styles.rowMain} onClick={() => navigate("/stock")} title="Открыть склад">
                      {content}
                    </button>
                  ) : (
                    <div className={styles.rowMain}>{content}</div>
                  )}
                  {r.source === "manual" && r.ref ? (
                    <button type="button" className={styles.del} onClick={() => remove(r.ref!, `${CATEGORY_LABEL[r.category]} ${money(r.amount)}`)} aria-label="Удалить расход">
                      ✕
                    </button>
                  ) : (
                    <span className={styles.delSpace} aria-hidden="true">
                      {toStock ? "›" : ""}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {listRows.length > limit && (
          <button type="button" className={styles.more} onClick={() => setLimit((l) => l + PAGE)}>
            Показать ещё · осталось {listRows.length - limit}
          </button>
        )}
        {deleted.length > 0 && (
          <>
            <button type="button" className={styles.more} onClick={() => setShowDeleted((v) => !v)} aria-expanded={showDeleted}>
              {showDeleted ? "Скрыть удалённые" : `Удалённые · ${deleted.length}`}
            </button>
            {showDeleted && (
              <ul className={styles.list}>
                {deleted.map((e) => (
                  <li key={e.id} className={[styles.row, styles.deleted].join(" ")}>
                    <div className={styles.rowMain}>
                      <span className={styles.date}>{shortDay(e.date)}</span>
                      <span className={styles.cat}>
                        <i style={{ background: CATEGORY_COLOR[e.category] }} aria-hidden="true" />
                        {CATEGORY_LABEL[e.category]}
                      </span>
                      <span className={styles.note}>{e.note}</span>
                      <span className={styles.source}>удалён</span>
                      <b className={styles.sum}>{money(e.amount)}</b>
                    </div>
                    <button type="button" className={styles.restore} onClick={() => restoreExpense(e.id)}>
                      Вернуть
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Card>

      <RecurringList list={expenses.recurring} on={on} onAdd={() => setForm("monthly")} onToast={showToast} />

      {form && <ExpenseForm monthly={form === "monthly"} onClose={() => setForm(null)} onSaved={(t) => showToast(t)} />}

      {toast && (
        <div className={styles.toast} role="status">
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={() => {
                toast.undo!();
                setToast(null);
              }}
            >
              Отменить
            </button>
          )}
        </div>
      )}
    </>
  );
}

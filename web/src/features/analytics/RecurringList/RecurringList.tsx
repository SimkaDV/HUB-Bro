import { useState } from "react";
import {
  CATEGORY_LABEL,
  deleteRecurring,
  lastChargedMonth,
  monthOf,
  NOT_IN_PROFIT,
  recurringAmount,
  recurringLeftThisMonth,
  recurringMonthly,
  setRecurringAmount,
  setRecurringEnd,
  upcomingRecurring,
  type ManualCategory,
  type Recurring,
} from "@/shared/analytics";
import { Button, Card, Collapse, Input } from "@/shared/ui";
import { CATEGORY_COLOR } from "../categoryColors";
import { ConfirmPopover } from "../ConfirmPopover/ConfirmPopover";
import { money, monthLabel, shortDay, sinceMonth } from "../format";
import styles from "./RecurringList.module.css";

// Постоянные расходы — docs/ANALYTICS.md, раздел 8 («Расходы»). Сумма меняется с месяца, отмена — последний месяц.

type Props = {
  list: Recurring[];
  on: string;
  onAdd: () => void;
  onToast: (text: string) => void;
};

export function RecurringList({ list, on, onAdd, onToast }: Props) {
  const month = monthOf(on);
  const active = list.filter((r) => !r.endMonth || r.endMonth >= month);
  const ended = list.filter((r) => r.endMonth && r.endMonth < month);
  const upcoming = upcomingRecurring(list, on);
  const left = recurringLeftThisMonth(list, on);
  const monthly = recurringMonthly(list, month);
  const [showEnded, setShowEnded] = useState(false);

  const byCat = new Map<ManualCategory, number>();
  for (const r of active) {
    const a = recurringAmount(r, month);
    if (a != null) byCat.set(r.category, (byCat.get(r.category) ?? 0) + a);
  }

  return (
    <section className={styles.section} aria-labelledby="recurring-title">
      <div className={styles.head}>
        <h2 id="recurring-title">Постоянные расходы</h2>
        <Button variant="secondary" onClick={onAdd}>
          + Постоянный
        </Button>
      </div>

      {list.length === 0 ? (
        <Card className={styles.empty}>
          Подписки, зарплаты, накопления — всё, что списывается каждый месяц. Добавь один раз, дальше посчитается само.
        </Card>
      ) : (
        <>
          <div className={styles.summary}>
            <Card className={styles.sumCard}>
              <span className={styles.muted}>В месяц</span>
              <b className={styles.big}>{money(monthly)}</b>
              <span className={styles.cats}>
                {[...byCat]
                  .sort((a, b) => b[1] - a[1])
                  .map(([c, v]) => (
                    <span key={c}>
                      <i style={{ background: CATEGORY_COLOR[c] }} /> {CATEGORY_LABEL[c]} {money(v)}
                    </span>
                  ))}
              </span>
            </Card>
            <Card className={styles.sumCard}>
              <span className={styles.muted}>Скоро спишется · 7 дней</span>
              {upcoming.length === 0 ? (
                <span className={styles.muted}>ничего</span>
              ) : (
                <ul className={styles.upcoming}>
                  {upcoming.map((u) => (
                    <li key={`${u.recurring.id}${u.date}`}>
                      <span>{shortDay(u.date)}</span>
                      <span className={styles.name}>{u.recurring.name}</span>
                      <b>{money(u.amount)}</b>
                    </li>
                  ))}
                </ul>
              )}
              {left > 0 && <span className={styles.muted}>до конца месяца ещё {money(left)}</span>}
            </Card>
          </div>

          <div className={styles.grid}>
            {active.map((r) => (
              <RecurringCard key={r.id} r={r} on={on} onToast={onToast} />
            ))}
          </div>

          {ended.length > 0 && (
            <>
              <button type="button" className={styles.more} onClick={() => setShowEnded((v) => !v)} aria-expanded={showEnded}>
                {showEnded ? "Скрыть отменённые" : `Отменённые · ${ended.length}`}
              </button>
              <Collapse open={showEnded}>
                <div className={styles.grid}>
                  {ended.map((r) => (
                    <RecurringCard key={r.id} r={r} on={on} onToast={onToast} />
                  ))}
                </div>
              </Collapse>
            </>
          )}
        </>
      )}
    </section>
  );
}

function RecurringCard({ r, on, onToast }: { r: Recurring; on: string; onToast: Props["onToast"] }) {
  const month = monthOf(on);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<null | "cancel" | "delete">(null);
  const current = recurringAmount(r, month) ?? r.amounts.at(-1)?.amount ?? 0;
  const [amount, setAmount] = useState(String(current));
  const [from, setFrom] = useState(month);
  const first = r.amounts[0]?.from;
  const ended = r.endMonth != null && r.endMonth < month;
  const ending = r.endMonth != null && r.endMonth >= month;
  const notStarted = first != null && first > month;
  const history = r.amounts.length > 1 ? r.amounts : [];

  const end = lastChargedMonth(r, on);
  const charged = first != null && end >= first;
  const cancel = () => {
    setRecurringEnd(r.id, end);
    setConfirm(null);
    onToast(`«${r.name}» отменён`);
  };
  const remove = () => {
    deleteRecurring(r.id);
    onToast(`«${r.name}» удалён`);
  };

  const save = () => {
    const v = Number(amount.replace(/\s/g, "").replace(",", "."));
    if (!(v > 0) || !from) return;
    setRecurringAmount(r.id, from, v);
    setEditing(false);
    onToast(`«${r.name}»: ${money(v)} ${sinceMonth(from)}`);
  };

  return (
    <Card className={[styles.card, ended ? styles.ended : ""].join(" ")}>
      <div className={styles.cardHead}>
        <span className={styles.dot} style={{ background: CATEGORY_COLOR[r.category] }} aria-hidden="true" />
        <div className={styles.cardTitle}>
          <b>{r.name}</b>
          <span className={styles.muted}>
            {CATEGORY_LABEL[r.category]}
            {NOT_IN_PROFIT.has(r.category) && " · не в прибыли"}
          </span>
        </div>
        <b className={styles.amount}>{money(current)}</b>
      </div>
      <p className={styles.muted}>
        {ended
          ? `отменён · последний раз ${monthLabel(r.endMonth!)}`
          : ending
            ? `спишется ${r.day}-го последний раз (${monthLabel(r.endMonth!)})`
            : notStarted
              ? `начнётся ${sinceMonth(first!)} · ${r.day}-го`
              : `каждый месяц ${r.day}-го · ${sinceMonth(first ?? month)}`}
      </p>
      {history.length > 0 && (
        <p className={styles.history}>
          {history.map((a) => `${money(a.amount)} ${sinceMonth(a.from)}`).join(" → ")}
        </p>
      )}

      {editing ? (
        <div className={styles.edit}>
          <Input id={`amt-${r.id}`} label="Новая сумма" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Input id={`from-${r.id}`} label="С месяца" type="month" value={from} onChange={(e) => setFrom(e.target.value)} />
          <p className={styles.muted}>Прошлые месяцы не поменяются.</p>
          <div className={styles.actions}>
            <Button onClick={save}>Сохранить</Button>
            <Button variant="secondary" className={styles.onCard} onClick={() => setEditing(false)}>
              Отмена
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles.actions}>
          {ended ? null : ending ? (
            <Button
              variant="secondary"
              className={styles.onCard}
              onClick={() => {
                setRecurringEnd(r.id, undefined);
                onToast(`«${r.name}» снова идёт`);
              }}
            >
              Не отменять
            </Button>
          ) : (
            <>
              <Button variant="secondary" className={styles.onCard} onClick={() => setEditing(true)}>
                Сумма
              </Button>
              <Button variant="secondary" className={styles.onCard} onClick={() => setConfirm("cancel")}>
                Отменить
              </Button>
            </>
          )}
          <Button variant="secondary" className={styles.onCard} onClick={() => setConfirm("delete")}>
            Удалить
          </Button>
          {confirm === "cancel" && (
            <ConfirmPopover
              text={`Вы уверены? «${r.name}» больше не будет списываться${charged ? `, последний раз — ${monthLabel(end)}` : ""}. Прошлые списания останутся в расходах.`}
              yes="Отменить"
              onYes={cancel}
              onNo={() => setConfirm(null)}
            />
          )}
          {confirm === "delete" && (
            <ConfirmPopover
              text={`Вы уверены? «${r.name}» удалится совсем — вместе со всеми прошлыми списаниями. Если подписку просто отменил — нажми «Отменить».`}
              yes="Удалить"
              onYes={remove}
              onNo={() => setConfirm(null)}
            />
          )}
        </div>
      )}
    </Card>
  );
}

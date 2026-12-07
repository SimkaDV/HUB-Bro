import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  addExpense,
  addRecurring,
  CATEGORY_LABEL,
  MANUAL_CATEGORIES,
  monthOf,
  today,
  type ManualCategory,
} from "@/shared/analytics";
import { Button, FilterChip, Input } from "@/shared/ui";
import { CATEGORY_COLOR } from "../categoryColors";
import styles from "./ExpenseForm.module.css";

// Быстрое добавление расхода — docs/ANALYTICS.md, раздел 8 («Расходы»). Сумма → категория → «Добавить».

const SLIDE_MS = 240;

type Props = { monthly?: boolean; onClose: () => void; onSaved: (text: string) => void };

const HINT: Partial<Record<ManualCategory, string>> = {
  subscriptions: "Подписку Авито не вноси — тариф приходит из Авито сам.",
  savings: "Отложенные деньги — видно в движении денег, в прибыль не входят.",
  supplies: "Пакеты, наклейки, ленты. Джинсы — через поставку на складе.",
  equipment: "Можно размазать на несколько месяцев — в прибыль пойдёт по частям.",
};

export function ExpenseForm({ monthly: initialMonthly = false, onClose, onSaved }: Props) {
  const on = today();
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<ManualCategory | null>(null);
  const [date, setDate] = useState(on);
  const [note, setNote] = useState("");
  const [monthly, setMonthly] = useState(initialMonthly);
  const [name, setName] = useState("");
  const [day, setDay] = useState(String(Math.min(28, Number(on.slice(8)))));
  const [spread, setSpread] = useState("1");
  const [closing, setClosing] = useState(false);
  const [tried, setTried] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);

  const sum = Number(amount.replace(/\s/g, "").replace(",", "."));
  const dayNum = Number(day);
  const problems = [
    !(sum > 0) && "Укажи сумму",
    !category && "Выбери категорию",
    monthly && !(dayNum >= 1 && dayNum <= 28) && "День списания — от 1 до 28",
  ].filter(Boolean) as string[];

  const close = () => {
    setClosing(true);
    window.setTimeout(onClose, SLIDE_MS);
  };

  useEffect(() => {
    amountRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (problems.length || !category || closing) return;
    const comment = note.trim() || undefined;
    if (monthly) {
      const title = name.trim() || CATEGORY_LABEL[category];
      addRecurring({ name: title, category, day: dayNum, from: monthOf(date), amount: sum });
      onSaved(`Постоянный расход «${title}» добавлен`);
    } else {
      const months = category === "equipment" ? Math.max(1, Math.min(36, Math.floor(Number(spread) || 1))) : undefined;
      addExpense({ date, category, amount: sum, note: comment, spreadMonths: months && months > 1 ? months : undefined });
      onSaved(`Расход ${CATEGORY_LABEL[category].toLowerCase()} добавлен`);
    }
    close();
  };

  return (
    <div className={`${styles.overlay} ${closing ? styles.closing : ""}`} onMouseDown={close}>
      <form className={styles.panel} onMouseDown={(e) => e.stopPropagation()} onSubmit={submit} aria-label="Новый расход" noValidate>
        <div className={styles.header}>
          <h2>Новый расход</h2>
          <button type="button" className={styles.close} onClick={close} aria-label="Закрыть">
            ✕
          </button>
        </div>

        <div className={styles.body}>
          <label className={styles.amount}>
            <span className={styles.label}>Сумма</span>
            <span className={styles.amountRow}>
              <input
                ref={amountRef}
                inputMode="decimal"
                placeholder="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^\d.,\s]/g, ""))}
                aria-invalid={tried && !(sum > 0)}
              />
              <span>₽</span>
            </span>
          </label>

          <div className={styles.switch} role="group" aria-label="Как часто">
            <button type="button" aria-pressed={!monthly} onClick={() => setMonthly(false)}>
              Разово
            </button>
            <button type="button" aria-pressed={monthly} onClick={() => setMonthly(true)}>
              Каждый месяц
            </button>
          </div>

          <div className={styles.group}>
            <span className={styles.label}>Категория</span>
            <div className={styles.chips}>
              {MANUAL_CATEGORIES.map((c) => (
                <span key={c} className={styles.chip} style={{ ["--dot" as string]: CATEGORY_COLOR[c] }}>
                  <FilterChip label={CATEGORY_LABEL[c]} selected={category === c} onClick={() => setCategory(c)} />
                </span>
              ))}
            </div>
            {category && HINT[category] && <p className={styles.hint}>{HINT[category]}</p>}
          </div>

          {monthly ? (
            <div className={styles.fields}>
              <Input id="exp-name" label="Название" placeholder={category ? CATEGORY_LABEL[category] : "Claude, Авито, зарплата Саше…"} value={name} onChange={(e) => setName(e.target.value)} />
              <Input
                id="exp-day"
                label="День списания"
                inputMode="numeric"
                value={day}
                onChange={(e) => setDay(e.target.value.replace(/\D/g, "").slice(0, 2))}
                aria-invalid={tried && !(dayNum >= 1 && dayNum <= 28)}
              />
              <Input id="exp-from" label="С месяца" type="month" value={monthOf(date)} onChange={(e) => e.target.value && setDate(`${e.target.value}-01`)} />
            </div>
          ) : (
            <div className={styles.fields}>
              <Input id="exp-date" label="Дата" type="date" value={date} max={on} onChange={(e) => e.target.value && setDate(e.target.value)} />
              {category === "equipment" && (
                <Input
                  id="exp-spread"
                  label="Размазать на, мес."
                  inputMode="numeric"
                  value={spread}
                  onChange={(e) => setSpread(e.target.value.replace(/\D/g, "").slice(0, 2))}
                />
              )}
            </div>
          )}

          {!monthly && <Input id="exp-note" label="Комментарий" placeholder="Необязательно" value={note} onChange={(e) => setNote(e.target.value)} />}
          {monthly && <p className={styles.hint}>День 29–31 не берём: в коротких месяцах его нет. Отменить или поменять сумму — в карточке постоянного расхода.</p>}
        </div>

        <div className={styles.footer}>
          {tried && problems.length > 0 && <p className={styles.problem}>{problems[0]}</p>}
          <Button type="submit" className={styles.submit}>
            Добавить
          </Button>
        </div>
      </form>
    </div>
  );
}

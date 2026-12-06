import type { Day, Month, Period, Step } from "./types";

// Местные дни, шаги и периоды. Описание — docs/ANALYTICS.md, разделы 5 («Даты») и 6.
// Дни — строки YYYY-MM-DD по местному времени: никаких toISOString (он в UTC и сдвигает день).

const pad = (n: number) => String(n).padStart(2, "0");

export const dayOf = (d: Date): Day => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** ISO-время → местный день. */
export const toDay = (iso: string): Day => dayOf(new Date(iso));
export const today = (): Day => dayOf(new Date());
/** День → Date в местную полночь (new Date("YYYY-MM-DD") дал бы UTC). */
export const parseDay = (d: Day) => {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(y, m - 1, dd);
};
export const addDays = (d: Day, n: number): Day => {
  const x = parseDay(d);
  x.setDate(x.getDate() + n);
  return dayOf(x);
};
export const monthOf = (d: Day): Month => d.slice(0, 7);
export const addMonths = (m: Month, n: number): Month => {
  const [y, mm] = m.split("-").map(Number);
  const x = new Date(y, mm - 1 + n, 1);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}`;
};
export const daysInMonth = (m: Month) => {
  const [y, mm] = m.split("-").map(Number);
  return new Date(y, mm, 0).getDate();
};
/** Дней в периоде включительно. */
export const periodLength = (p: Period) => Math.round((parseDay(p.to).getTime() - parseDay(p.from).getTime()) / 86400000) + 1;
export const inPeriod = (d: Day, p: Period) => d >= p.from && d <= p.to;

/** Начало шага, в который попадает день: сам день, понедельник недели, 1-е число. */
export function stepStart(d: Day, step: Step): Day {
  if (step === "day") return d;
  if (step === "month") return `${monthOf(d)}-01`;
  const wd = (parseDay(d).getDay() + 6) % 7; // пн = 0
  return addDays(d, -wd);
}

export function stepEnd(d: Day, step: Step): Day {
  const s = stepStart(d, step);
  if (step === "day") return s;
  if (step === "week") return addDays(s, 6);
  return `${monthOf(s)}-${pad(daysInMonth(monthOf(s)))}`;
}

/** Шаг, в который попадает день, как период. */
export const stepPeriod = (d: Day, step: Step): Period => ({ from: stepStart(d, step), to: stepEnd(d, step) });

/** Период, который выбирают кнопками: текущий день / неделя / месяц, содержащий `on`. */
export type PeriodKind = Step | "custom";

export const currentPeriod = (kind: Step, on: Day = today()): Period => stepPeriod(on, kind);

/**
 * С чем сравнивать. Незаконченный период режется по сегодня и сравнивается с таким же отрезком:
 * - день — тот же день недели неделю назад;
 * - неделя — те же дни прошлой недели;
 * - месяц — те же числа прошлого месяца (31-е в 30-дневном — по последнее число);
 * - свой — столько же дней прямо перед ним.
 * → { current, previous }: current — уже обрезанный по сегодня отрезок.
 */
export function comparePeriods(kind: PeriodKind, p: Period, on: Day = today()): { current: Period; previous: Period } {
  const current: Period = { from: p.from, to: p.to > on ? on : p.to };
  if (current.to < current.from) return { current, previous: current };
  if (kind === "day") return { current, previous: { from: addDays(current.from, -7), to: addDays(current.to, -7) } };
  if (kind === "week") return { current, previous: { from: addDays(current.from, -7), to: addDays(current.to, -7) } };
  if (kind === "month") {
    const prevMonth = addMonths(monthOf(current.from), -1);
    // Месяц закончился (смотрим прошлый) — с прошлым месяцем целиком: ноябрь (30 дней) с октябрём (31).
    const full = Number(current.to.slice(8)) === daysInMonth(monthOf(current.to));
    const last = full ? daysInMonth(prevMonth) : Math.min(Number(current.to.slice(8)), daysInMonth(prevMonth));
    return { current, previous: { from: `${prevMonth}-01`, to: `${prevMonth}-${pad(last)}` } };
  }
  const len = periodLength(current);
  return { current, previous: { from: addDays(current.from, -len), to: addDays(current.from, -1) } };
}

/**
 * Соседний период для стрелок ‹ ›: день ±1, неделя ±7, месяц ±1 месяц (целиком), свой — на свою длину.
 * `dir`: -1 назад, 1 вперёд.
 */
export function shiftPeriod(kind: PeriodKind, p: Period, dir: -1 | 1): Period {
  if (kind === "day" || kind === "week") return stepPeriod(addDays(p.from, dir * (kind === "day" ? 1 : 7)), kind);
  if (kind === "month") return stepPeriod(`${addMonths(monthOf(p.from), dir)}-01`, "month");
  const len = periodLength(p);
  return { from: addDays(p.from, dir * len), to: addDays(p.to, dir * len) };
}

/** Шаг столбиков для своего периода: до 14 дней — дни, до ~3 месяцев — недели, дальше месяцы. */
export function autoStep(p: Period): Step {
  const len = periodLength(p);
  if (len <= 14) return "day";
  if (len <= 92) return "week";
  return "month";
}

/** Столбики: шаги, на которые делится период (крайние обрезаются по границам периода). */
export function buckets(p: Period, step: Step): Period[] {
  const out: Period[] = [];
  let cur = p.from;
  while (cur <= p.to) {
    const end = stepEnd(cur, step);
    out.push({ from: cur, to: end > p.to ? p.to : end });
    cur = addDays(end, 1);
  }
  return out;
}

/** Все дни периода. */
export function daysOf(p: Period): Day[] {
  const out: Day[] = [];
  for (let d = p.from; d <= p.to; d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * Разбивка значений по столбикам. `values` — пары [день, число]; `done: false` у столбика, который ещё идёт
 * (содержит сегодня или будущее) — его рисуют светлее.
 */
export function series(p: Period, step: Step, values: Iterable<[Day, number]>, on: Day = today()) {
  const list = buckets(p, step).map((b) => ({ ...b, value: 0, done: b.to < on }));
  for (const [d, v] of values) {
    const b = list.find((x) => d >= x.from && d <= x.to);
    if (b) b.value += v;
  }
  return list;
}

/** Изменение к прошлому: доля (0.28 = +28%). Прошлого нет (0) — null, показывать «—». */
export const change = (cur: number, prev: number) => (prev === 0 ? null : (cur - prev) / Math.abs(prev));

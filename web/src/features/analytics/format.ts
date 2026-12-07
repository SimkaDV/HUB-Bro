import { parseDay, type Period, type Step } from "@/shared/analytics";

// Подписи цифр и дат на экранах аналитики.

const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });

export const money = (v: number) => `${nf.format(Math.round(v))} ₽`;
export const count = (v: number) => nf.format(v);
export const percent = (v: number) => `${Math.round(v * 100)}%`;

const MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const MONTHS_NOM = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

export const dayLabel = (d: string) => {
  const x = parseDay(d);
  return `${WEEKDAYS[x.getDay()]} ${x.getDate()} ${MONTHS[x.getMonth()]}`;
};

/** «1–7 дек», «28 ноя – 4 дек», «4 дек». */
export function rangeLabel(p: Period) {
  const a = parseDay(p.from);
  const b = parseDay(p.to);
  if (p.from === p.to) return `${a.getDate()} ${MONTHS[a.getMonth()]}`;
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return `${a.getDate()}–${b.getDate()} ${MONTHS[b.getMonth()]}`;
  return `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]}`;
}

/** Подпись столбика по шагу. */
export function bucketLabel(p: Period, step: Step) {
  if (step === "day") return dayLabel(p.from);
  if (step === "month") {
    const a = parseDay(p.from);
    return `${MONTHS_NOM[a.getMonth()]} ${a.getFullYear()}`;
  }
  return rangeLabel(p);
}

export const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00–${String(h + 1).padStart(2, "0")}:00`;

/** 1 заказ, 2 заказа, 5 заказов. */
export function plural(n: number, forms: [string, string, string]) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  const form = a > 10 && a < 20 ? forms[2] : b === 1 ? forms[0] : b >= 2 && b <= 4 ? forms[1] : forms[2];
  return `${count(n)} ${form}`;
}

/** «декабрь 2026» по месяцу YYYY-MM. */
export const monthLabel = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  return `${MONTHS_NOM[mm - 1]} ${y}`;
};

/** «7 дек» — коротко, без дня недели. */
export const shortDay = (d: string) => {
  const x = parseDay(d);
  return `${x.getDate()} ${MONTHS[x.getMonth()]}`;
};

const MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

/** «с сентября 2026» по месяцу YYYY-MM. */
export const sinceMonth = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  return `с ${MONTHS_GEN[mm - 1]} ${y}`;
};

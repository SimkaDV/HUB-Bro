import { useSyncExternalStore } from "react";
import { avitoRequest, avitoUserId } from "@/shared/avito/api";
import { connectionsStore } from "@/shared/connections";
import { addDays, toDay, today } from "./dates";
import { adStatsStore, replaceAvitoDays } from "./store";
import type { AdSpend, CommissionDay, Day, TariffDay } from "./types";

// Траты Авито по дням: реклама (целевые просмотры), комиссия за заказы, тариф. Описание — docs/ANALYTICS.md,
// раздел 2 и «Загрузка трат Авито». Один запрос отдаёт до полугода по дням, суммы в рублях.

type SpendingsResponse = {
  result: {
    groupings: { date: Day; spendings: { slug: string; value: number; services: { slug: string; value: number }[] }[] }[];
  };
};

/** Первая загрузка — полгода назад. Дальше — с последней загрузки, захватывая неделю: Авито поправляет свежие дни. */
const FIRST_DAYS = 180;
const OVERLAP_DAYS = 7;
/** Само обновляется при открытии «Аналитики», если с прошлой загрузки прошло больше часа. */
const STALE_MS = 60 * 60 * 1000;
/** Пробный тариф (копейки в день) не считаем — это не платная подписка. */
const TARIFF_MIN = 1;

export async function fetchSpendings(from: Day, to: Day) {
  const userId = await avitoUserId();
  const { result } = await avitoRequest<SpendingsResponse>(`/stats/v2/accounts/${userId}/spendings`, {
    method: "POST",
    body: { dateFrom: from, dateTo: to, grouping: "day", spendingTypes: ["all"] },
  });
  const ads: AdSpend[] = [];
  const commission: CommissionDay[] = [];
  const tariff: TariffDay[] = [];
  for (const g of result.groupings) {
    for (const s of g.spendings) {
      if (s.slug === "presence" && s.value > 0) ads.push({ date: g.date, itemId: null, amount: s.value });
      if (s.slug === "commission" && s.value > 0) commission.push({ date: g.date, amount: s.value });
      if (s.slug === "rest") {
        const v = s.services.filter((x) => x.slug === "tariff_ext").reduce((n, x) => n + x.value, 0);
        if (v >= TARIFF_MIN) tariff.push({ date: g.date, amount: v });
      }
    }
  }
  return { ads, commission, tariff };
}

// Состояние загрузки — только в памяти этой вкладки.
type SyncStatus = { running: boolean; error?: string };
let status: SyncStatus = { running: false };
const listeners = new Set<() => void>();
const setStatus = (s: SyncStatus) => {
  status = s;
  listeners.forEach((l) => l());
};
export const useAvitoSyncStatus = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
  );

/** Ключи Авито внесены в этом браузере. */
export const hasAvitoKeys = () => {
  const v = connectionsStore.get().avito.values;
  return Boolean(v.clientId && v.clientSecret);
};

/** Загрузить траты Авито и заменить ими дни отрезка. */
export async function syncAvitoSpendings(): Promise<void> {
  if (status.running) return;
  setStatus({ running: true });
  try {
    const to = today();
    const at = adStatsStore.get().syncedAt;
    const last = at ? toDay(at) : undefined;
    const from = last ? addDays(last < to ? last : to, -OVERLAP_DAYS) : addDays(to, -FIRST_DAYS);
    const data = await fetchSpendings(from, to);
    replaceAvitoDays(from, to, data);
    setStatus({ running: false });
  } catch (e) {
    setStatus({ running: false, error: e instanceof Error ? e.message : "Не получилось загрузить траты Авито" });
  }
}

/** Обновить, если есть ключи и данные старше часа (открыли «Аналитику»). */
export function syncAvitoSpendingsIfStale() {
  if (!hasAvitoKeys()) return;
  const at = adStatsStore.get().syncedAt;
  if (at && Date.now() - Date.parse(at) < STALE_MS) return;
  void syncAvitoSpendings();
}

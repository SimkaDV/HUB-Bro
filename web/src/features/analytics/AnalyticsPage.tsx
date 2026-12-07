import { useEffect, useState } from "react";
import { syncAvitoSpendingsIfStale } from "@/shared/analytics";
import { useSearchParams } from "react-router-dom";
import { Card, FilterChip, PageHeader } from "@/shared/ui";
import { Expenses } from "./Expenses/Expenses";
import { Overview } from "./Overview/Overview";
import { initialAnalyticsPeriod } from "./PeriodControls/PeriodControls";
import { TABS, type TabId } from "./tabs";
import styles from "./AnalyticsPage.module.css";

// Раздел «Аналитика»: вкладки по docs/ANALYTICS.md, раздел 1. Готовы «Обзор» и «Расходы», остальные — позже.

export default function AnalyticsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get("tab"))?.id ?? "overview") as TabId;
  const [period, setPeriod] = useState(initialAnalyticsPeriod);
  // Траты Авито (реклама, комиссия, тариф) — подтягиваем при открытии раздела, если старше часа.
  useEffect(syncAvitoSpendingsIfStale, []);
  const open = (id: TabId) => setParams(id === "overview" ? {} : { tab: id });

  return (
    <>
      <PageHeader title="Аналитика" />
      <nav className={styles.tabs} aria-label="Вкладки аналитики">
        {TABS.map((t) => (
          <FilterChip key={t.id} label={t.label} selected={tab === t.id} onClick={() => open(t.id)} />
        ))}
      </nav>
      {tab === "overview" ? (
        <Overview onOpen={open} state={period} onChange={setPeriod} />
      ) : tab === "expenses" ? (
        <Expenses state={period} onChange={setPeriod} />
      ) : (
        <Card className={styles.soon}>
          <p className={styles.soonTitle}>Скоро</p>
          <p className={styles.soonText}>Вкладку ещё делаем. Пока главные цифры — в «Обзоре».</p>
        </Card>
      )}
    </>
  );
}

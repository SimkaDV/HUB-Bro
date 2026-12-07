import { hasAvitoKeys, syncAvitoSpendings, useAdStats, useAvitoSyncStatus } from "@/shared/analytics";
import { useConnections } from "@/shared/connections";
import { Button } from "@/shared/ui";
import styles from "./AvitoSpendings.module.css";

// Траты Авито для аналитики (реклама, комиссия, тариф по дням) — docs/SETTINGS.md, «Авито»; docs/ANALYTICS.md.

/** «8 декабря в 14:20». */
const when = (iso: string) =>
  new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).replace(",", " в");

export function AvitoSpendings() {
  useConnections(); // перерисовать, когда ключи сохранили
  const { syncedAt } = useAdStats();
  const { running, error } = useAvitoSyncStatus();
  const keys = hasAvitoKeys();

  return (
    <div className={styles.box}>
      <div className={styles.text}>
        <b>Траты для аналитики</b>
        <span>
          Реклама, комиссия и тариф Авито по дням. Обновляются сами, когда открываешь «Аналитику» (не чаще раза в час).
        </span>
        <span className={error ? styles.error : styles.muted}>
          {error ? `⚠ ${error}` : running ? "Загружаю…" : syncedAt ? `Загружено ${when(syncedAt)}` : "Ещё не загружали"}
        </span>
      </div>
      <Button variant="secondary" onClick={() => void syncAvitoSpendings()} disabled={!keys || running}>
        {running ? "Загружаю…" : "Обновить из Авито"}
      </Button>
    </div>
  );
}

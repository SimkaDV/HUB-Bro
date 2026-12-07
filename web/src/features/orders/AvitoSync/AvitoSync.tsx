import { outdatedNote, reportQueue, reportSummary, reportWarnings, useAvitoLink } from "@/shared/avito";
import styles from "./AvitoSync.module.css";

/** Что сейчас со сверкой с Авито: идёт (по кнопке или сама), ошибка или итог последнего приёма. */
export function AvitoSync() {
  const link = useAvitoLink();
  const outdated = outdatedNote(link.version);
  return (
    <>
      {outdated && <p className={`${styles.note} ${styles.error}`}>⚠ {outdated}</p>}
      <SyncState />
    </>
  );
}

function SyncState() {
  const link = useAvitoLink();
  if (link.collecting || link.status?.running)
    return <p className={styles.note}>{link.progress ?? link.status?.running?.progress ?? "Сверяю заказы с Авито…"}</p>;
  if (link.error) return <p className={`${styles.note} ${styles.error}`}>{link.error}</p>;
  if (!link.last) return null;
  const queue = reportQueue(link.last);
  return (
    <div className={styles.note}>
      <p>Из Авито — {reportSummary(link.last)}</p>
      {queue && <p>{queue}</p>}
      {reportWarnings(link.last).map((w) => (
        <p key={w} className={styles.error}>
          ⚠ {w}
        </p>
      ))}
    </div>
  );
}

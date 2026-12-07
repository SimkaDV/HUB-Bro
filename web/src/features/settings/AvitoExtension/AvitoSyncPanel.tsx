import { collectFromAvito, saveAvitoSyncSettings, type AvitoExtStatus, type AvitoLastRun } from "@/shared/avito";
import { Button } from "@/shared/ui";
import form from "../form.module.css";
import styles from "./AvitoExtension.module.css";

const INTERVALS = [5, 10, 15, 30, 60];
const CARDS = [0, 10, 20, 30, 50];

const time = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const clock = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });
const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });

const TRIGGER: Record<AvitoLastRun["trigger"], string> = { auto: "сама", hub: "кнопкой в кабинете", avito: "кнопкой на Авито" };
const TRANSPORT = { worker: "из фона расширения", tab: "во вкладке Авито" };

function lastRunLines(l: AvitoLastRun): string[] {
  const how = [TRIGGER[l.trigger], l.transport ? TRANSPORT[l.transport] : ""].filter(Boolean).join(", ");
  const head = `${time.format(new Date(l.at))} · ${how}`;
  if (!l.ok) return [`${head}: ${l.error ?? "не получилось"}`];
  const s = l.stats;
  return [
    `${head}: ${l.orders ?? 0} заказов${l.archived ? ` (из архива ${l.archived})` : ""}, карточек прочитано ${l.cardsRead ?? 0}, в очереди ${l.cardsLeft ?? 0}`,
    s ? `запросов ${s.requests} · 429: ${s.limited}${s.waitedSec ? ` · ждали ${s.waitedSec} с` : ""}${s.secs ? ` · ${s.secs} с` : ""}` : "",
    l.error ? `⚠ ${l.error}` : "",
  ].filter(Boolean);
}

/** Настройки сверки (живут в расширении) и счётчики запросов к Авито. Расширение 0.3.0+. */
export function AvitoSyncPanel({ status }: { status: AvitoExtStatus }) {
  const { settings, last, days, running, nextAt, archiveAt } = status;
  const dayKeys = Object.keys(days).sort().reverse().slice(0, 7);

  return (
    <>
      <div className={styles.row}>
        <label className={styles.check}>
          <input type="checkbox" checked={settings.autoSync} onChange={(e) => saveAvitoSyncSettings({ autoSync: e.target.checked })} />
          Сверять с Авито самим каждые
        </label>
        <select
          className={`${form.input} ${styles.select}`}
          value={settings.intervalMin}
          disabled={!settings.autoSync}
          aria-label="Интервал сверки"
          onChange={(e) => saveAvitoSyncSettings({ intervalMin: Number(e.target.value) })}
        >
          {[...new Set([...INTERVALS, settings.intervalMin])].sort((a, b) => a - b).map((n) => (
            <option key={n} value={n}>
              {n} мин
            </option>
          ))}
        </select>
      </div>
      <div className={styles.row}>
        <span className={styles.check}>Карточек заказов за прогон</span>
        <select
          className={`${form.input} ${styles.select}`}
          value={settings.cardsPerRun}
          aria-label="Карточек за прогон"
          onChange={(e) => saveAvitoSyncSettings({ cardsPerRun: Number(e.target.value) })}
        >
          {[...new Set([...CARDS, settings.cardsPerRun])].sort((a, b) => a - b).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>
      <p className={form.hint}>
        Сверка проходит весь список заказов Авито; карточки (цена, объявление, комиссия, номер отправления) дочитываются
        порциями. Работает, пока открыт Chrome; если Авито не пустит из фона — нужна открытая вкладка Авито.
      </p>

      <div className={styles.row}>
        <Button variant="secondary" disabled={Boolean(running)} onClick={() => collectFromAvito({ archive: true })}>
          Сверить с архивом
        </Button>
        <span className={form.hint}>
          {archiveAt === undefined
            ? "Архив Авито — с расширения 0.3.2"
            : `Архив Авито: ${archiveAt ? `сверяли ${time.format(new Date(archiveAt))}` : "ещё не сверяли"}`}
        </span>
      </div>
      <p className={form.hint}>
        В основном списке Авито держит заказы за ~2 месяца, старше — уносит в архив. Архив сверяем сами раз в сутки
        вместе с обычной сверкой, кнопкой — сразу. Хабро заказы не удаляет, поэтому всё, что хоть раз пришло, остаётся.
      </p>

      <div className={form.hint}>
        {running ? (
          <p>Сейчас сверяю: {running.progress ?? "…"}</p>
        ) : (
          <>
            {last ? lastRunLines(last).map((l) => <p key={l}>{l}</p>) : <p>Ещё не сверяли</p>}
            <p>{settings.autoSync && nextAt ? `Следующая сверка в ${clock.format(new Date(nextAt))}` : "Автосверка выключена"}</p>
          </>
        )}
      </div>

      {dayKeys.length > 0 && (
        <table className={styles.table}>
          <thead>
            <tr>
              <th>День</th>
              <th>Прогонов</th>
              <th>Запросов</th>
              <th>429</th>
              <th>Ждали</th>
              <th>Карточек</th>
              <th>В очереди</th>
            </tr>
          </thead>
          <tbody>
            {dayKeys.map((k) => {
              const d = days[k];
              return (
                <tr key={k}>
                  <td>{dayLabel(k)}</td>
                  <td>{d.runs}</td>
                  <td>{d.requests}</td>
                  <td>{d.limited}</td>
                  <td>{d.waitedSec ? `${d.waitedSec} с` : "—"}</td>
                  <td>{d.cards}</td>
                  <td>{d.cardsLeft ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

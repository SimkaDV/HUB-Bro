import { useState } from "react";
import { importAvitoText, outdatedNote, reportQueue, reportSummary, reportWarnings, type AvitoLink } from "@/shared/avito";
import { Button } from "@/shared/ui";
import form from "../form.module.css";
import styles from "./AvitoExtension.module.css";
import { AvitoSyncPanel } from "./AvitoSyncPanel";

/** Как поставить расширение, настройки сверки и счётчики, запасной путь — вставить заказы, скопированные на Авито. */
export function AvitoExtension({ link }: { link: AvitoLink }) {
  const { version, status } = link;
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ ok: boolean; lines: string[] } | null>(null);
  const outdated = outdatedNote(version);

  const paste = () => {
    const r = importAvitoText(text.trim());
    if (typeof r === "string") setResult({ ok: false, lines: [r] });
    else {
      setResult({ ok: true, lines: [reportSummary(r), reportQueue(r), ...reportWarnings(r).map((w) => `⚠ ${w}`)].filter(Boolean) });
      setText("");
    }
  };

  return (
    <div className={form.form}>
      {outdated && <p className={styles.error}>⚠ {outdated}</p>}
      {version && status ? (
        <>
          <p className={styles.text}>Расширение {version} на связи. Сверка — сама по расписанию, кнопкой «Подтянуть из Авито» на «Заказах» или на плашке на странице заказов Авито.</p>
          <AvitoSyncPanel status={status} />
        </>
      ) : version ? (
        <p className={styles.text}>
          Расширение {version} на связи, но старое: обновите папку <code>extension</code> и нажмите у расширения «Обновить» —
          с 0.3.0 есть полная сверка, автосверка и настройки здесь.
        </p>
      ) : (
        <ol className={styles.steps}>
          <li>
            Откройте <code>chrome://extensions</code> и включите «Режим разработчика» справа сверху.
          </li>
          <li>
            «Загрузить распакованное» → папка <code>extension</code> из проекта HUB BRO. Уже стоит — обновите папку
            и нажмите у расширения «Обновить»: нужна версия 0.3.2.
          </li>
          <li>Войдите в Авито в этом же Chrome и обновите эту страницу.</li>
        </ol>
      )}

      <label className={form.field}>
        <span className={form.label}>
          Вставить заказы <span className={form.optional}>— если кнопка «Скопировать» на Авито</span>
        </span>
        <textarea
          className={`${form.input} ${styles.area}`}
          placeholder="Вставьте сюда то, что скопировали на странице заказов Авито"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      {result && (
        <div className={result.ok ? form.hint : styles.error}>
          {result.lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
      )}
      <div className={form.footer}>
        <Button disabled={text.trim() === ""} onClick={paste}>
          Принять заказы
        </Button>
      </div>
    </div>
  );
}

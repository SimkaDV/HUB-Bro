import { useState } from "react";
import { StatusBadge } from "@/shared/ui";
import { canCancel, formatDay } from "../delivery";
import { compareSizes, formatRub } from "@/shared/stock";
import type { Batch, Model, SettingsLogEntry, WriteOff } from "@/shared/stock";
import { reasonLabel } from "../writeoff";
import styles from "./HistoryView.module.css";

type Props = {
  models: Model[];
  log: SettingsLogEntry[];
  onCancel: (modelId: string, batchId: string) => void;
  onCancelWriteOff: (modelId: string, writeOffId: string, note: string) => void;
};

type Entry =
  | { kind: "delivery"; at: string; model: Model; batch: Batch }
  | { kind: "settings"; at: string; entry: SettingsLogEntry }
  | { kind: "writeoff"; at: string; model: Model; w: WriteOff }
  | { kind: "writeoffCancel"; at: string; model: Model; w: WriteOff };

type Filter = "all" | "delivery" | "writeoff" | "settings";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Всё" },
  { id: "delivery", label: "Поставки" },
  { id: "writeoff", label: "Списания" },
  { id: "settings", label: "Настройки" },
];

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** История склада: поставки (что, откуда, по какой цене, сколько каких размеров) и изменения настроек. */
export function HistoryView({ models, log, onCancel, onCancelWriteOff }: Props) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [undoId, setUndoId] = useState<string | null>(null);
  const [undoNote, setUndoNote] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const entries: Entry[] = [
    ...models.flatMap((model) => model.batches.map((batch) => ({ kind: "delivery" as const, at: batch.addedAt, model, batch }))),
    ...log.map((entry) => ({ kind: "settings" as const, at: entry.at, entry })),
    ...models.flatMap((model) =>
      (model.writeOffs ?? []).flatMap((w) => [
        { kind: "writeoff" as const, at: w.at, model, w },
        ...(w.cancelledAt ? [{ kind: "writeoffCancel" as const, at: w.cancelledAt, model, w }] : []),
      ]),
    ),
  ]
    .filter((e) => filter === "all" || e.kind === filter || (filter === "writeoff" && e.kind === "writeoffCancel"))
    .sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div className={styles.list}>
      <div className={styles.filters} role="tablist" aria-label="Что показывать">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            className={filter === f.id ? styles.activeFilter : ""}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {entries.length === 0 && <p className={styles.empty}>Здесь пока пусто.</p>}

      {entries.map((e) => {
        if (e.kind === "settings")
          return (
            <article key={e.entry.id} className={styles.settingsEntry}>
              <span className={styles.time}>{formatDateTime(e.at)}</span>
              <span className={styles.tag}>Настройки</span>
              <span>{e.entry.text}</span>
            </article>
          );
        if (e.kind === "writeoffCancel")
          return (
            <article key={`${e.w.id}:cancel`} className={styles.settingsEntry}>
              <span className={styles.time}>{formatDateTime(e.at)}</span>
              <span className={styles.tag}>Отмена списания</span>
              <span>
                {e.model.name}, {e.w.size}: +{e.w.qty} шт. вернулись на полку · {e.w.cancelNote}
              </span>
            </article>
          );
        if (e.kind === "writeoff") {
          const { model, w } = e;
          const batchName = model.batches.find((b) => b.id === w.batchId)?.name ?? "";
          return (
            <article key={w.id} className={`${styles.entry} ${w.cancelledAt ? styles.cancelled : ""}`}>
              <div className={styles.head}>
                <span className={styles.time}>{formatDateTime(w.at)}</span>
                <h3 className={styles.title}>Списание · {model.name}</h3>
                {w.cancelledAt && <StatusBadge tone="danger">Отменено {formatDay(w.cancelledAt.slice(0, 10))}</StatusBadge>}
              </div>
              <p className={styles.meta}>
                {w.size} × {w.qty} · «{batchName}» · {reasonLabel(w)}
              </p>
              {w.orders && <p className={styles.meta}>Сняли резерв: {w.orders.map((o) => `№${o}`).join(", ")}</p>}
              {w.fromReturn && <p className={styles.meta}>Брак из возврата: с полки не вычиталось, заказ закрыт — не отменяется</p>}
              <div className={styles.foot}>
                <span>
                  <b>{w.fromReturn ? "из учёта" : `−${w.qty} шт.`}</b>
                </span>
                {!w.cancelledAt &&
                  !w.fromReturn &&
                  (undoId === w.id ? (
                    <span className={styles.confirm}>
                      <input
                        className={styles.note}
                        value={undoNote}
                        onChange={(ev) => setUndoNote(ev.target.value)}
                        placeholder="Почему отменяем — обязательно"
                        aria-label="Причина отмены списания"
                        autoFocus
                      />
                      <button
                        type="button"
                        className={styles.danger}
                        disabled={!undoNote.trim()}
                        onClick={() => {
                          onCancelWriteOff(model.id, w.id, undoNote);
                          setUndoId(null);
                        }}
                      >
                        Вернуть на полку
                      </button>
                      <button type="button" className={styles.link} onClick={() => setUndoId(null)}>
                        Нет
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className={styles.link}
                      onClick={() => {
                        setUndoId(w.id);
                        setUndoNote("");
                      }}
                    >
                      Отменить списание
                    </button>
                  ))}
              </div>
            </article>
          );
        }
        const { model, batch } = e;
        const qty = batch.delivered.reduce((s, d) => s + d.qty, 0);
        const cancellable = canCancel(model, batch);
        return (
          <article key={batch.id} className={`${styles.entry} ${batch.cancelledAt ? styles.cancelled : ""}`}>
            <div className={styles.head}>
              <span className={styles.date}>{formatDay(batch.date)}</span>
              <h3 className={styles.title}>Поставка · {model.name}</h3>
              {batch.cancelledAt && (
                <StatusBadge tone="danger">Отменена {formatDay(batch.cancelledAt.slice(0, 10))}</StatusBadge>
              )}
            </div>
            <p className={styles.meta}>
              «{batch.name}» · {batch.from} · {formatRub(batch.price)} за шт.
            </p>
            <div className={styles.sizes}>
              {[...batch.delivered]
                .sort((a, b) => compareSizes(a.size, b.size))
                .map((d) => (
                  <span key={d.size} className={styles.size}>
                    {d.size} <b>× {d.qty}</b>
                  </span>
                ))}
            </div>
            {batch.packs && batch.packs.length > 0 && (
              <p className={styles.meta}>
                Из них пачки: {batch.packs.map((p) => `«${p.name}» × ${p.count}`).join(", ")}
              </p>
            )}
            <div className={styles.foot}>
              <span>
                <b>+{qty} шт.</b> на {formatRub(batch.total)}
              </span>
              {!batch.cancelledAt &&
                (cancellable ? (
                  confirmId === batch.id ? (
                    <span className={styles.confirm}>
                      Отменить поставку? Остатки уберутся со склада.
                      <button
                        type="button"
                        className={styles.danger}
                        onClick={() => {
                          onCancel(model.id, batch.id);
                          setConfirmId(null);
                        }}
                      >
                        Да, отменить
                      </button>
                      <button type="button" className={styles.link} onClick={() => setConfirmId(null)}>
                        Нет
                      </button>
                    </span>
                  ) : (
                    <button type="button" className={styles.link} onClick={() => setConfirmId(batch.id)}>
                      Отменить поставку
                    </button>
                  )
                ) : (
                  <span className={styles.locked}>Из поставки уже есть заказы или списания — отменить нельзя</span>
                ))}
            </div>
          </article>
        );
      })}
    </div>
  );
}

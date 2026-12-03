import { useState } from "react";
import { Button, Input } from "@/shared/ui";
import type { Model, WriteOffReason } from "@/shared/stock";
import type { WriteOffInput } from "../settings";
import { ordersLosingReserve, WRITE_OFF_REASONS, writeOffProblem, writeOffSources } from "../writeoff";
import styles from "./WriteOffForm.module.css";

type Props = {
  model: Model;
  size: string;
  onSubmit: (input: WriteOffInput) => void;
  onCancel: () => void;
};

/** Списание штук размера: поставка, сколько, причина (обязательна). */
export function WriteOffForm({ model, size, onSubmit, onCancel }: Props) {
  const sources = writeOffSources(model, size);
  const [batchId, setBatchId] = useState(sources[0]?.batch.id ?? "");
  const [qtyText, setQtyText] = useState("1");
  const [reason, setReason] = useState<WriteOffReason | null>(null);
  const [note, setNote] = useState("");

  const src = sources.find((x) => x.batch.id === batchId) ?? sources[0];
  if (!src) return null;
  const max = src.shelf + src.reserves.length;
  const qty = Number(qtyText);
  const problem = writeOffProblem(qty, max, reason, note);
  const otherShelf = sources.filter((x) => x.batch.id !== src.batch.id).reduce((n, x) => n + x.shelf, 0);
  const losing = Number.isInteger(qty) && qty > 0 ? ordersLosingReserve(model, size, src.batch.id, Math.min(qty, max)) : [];

  return (
    <div className={styles.form}>
      <b>Списать {size}</b>
      {sources.length > 1 && (
        <div className={styles.row}>
          <span className={styles.label}>Поставка</span>
          {sources.map((x) => (
            <button
              key={x.batch.id}
              type="button"
              className={`${styles.chip} ${x.batch.id === src.batch.id ? styles.active : ""}`}
              aria-pressed={x.batch.id === src.batch.id}
              onClick={() => setBatchId(x.batch.id)}
            >
              «{x.batch.name}»
            </button>
          ))}
        </div>
      )}
      <div className={styles.row}>
        <span className={styles.label}>Сколько</span>
        <Input
          className={styles.qty}
          inputMode="numeric"
          value={qtyText}
          onChange={(e) => setQtyText(e.target.value.replace(/\D/g, ""))}
          aria-label="Сколько штук списать"
        />
        <span className={styles.hint}>
          из {max}: на полке {src.shelf}
          {src.reserves.length > 0 && `, в резерве ${src.reserves.length}`}
        </span>
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Причина</span>
        {WRITE_OFF_REASONS.map((r) => (
          <button
            key={r.id}
            type="button"
            className={`${styles.chip} ${reason === r.id ? styles.active : ""}`}
            aria-pressed={reason === r.id}
            onClick={() => setReason(r.id)}
          >
            {r.label}
          </button>
        ))}
      </div>
      {reason && (
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={reason === "other" ? "Что случилось — обязательно" : "Комментарий, если нужно"}
          aria-label="Комментарий к причине"
        />
      )}
      {losing.length > 0 && (
        <p className={styles.warn}>
          На полке не хватает — {losing.length === 1 ? "заказ потеряет" : "заказы потеряют"} резерв:{" "}
          {losing.map((o) => `№${o}`).join(", ")}.{" "}
          {otherShelf > 0 ? "Резерв возьмётся из другой поставки, где ещё есть." : "Заказ уйдёт в проблему «Нет на складе»."}
        </p>
      )}
      <div className={styles.actions}>
        <Button
          disabled={!!problem}
          onClick={() => onSubmit({ size, batchId: src.batch.id, qty, reason: reason!, note })}
        >
          Списать
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Отмена
        </Button>
        {problem && <span className={styles.hint}>{problem}</span>}
      </div>
    </div>
  );
}

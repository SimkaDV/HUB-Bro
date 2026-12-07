import { useSyncExternalStore } from "react";
import { mergeAvitoBatch, ordersStore, parseAvitoBatch, type AvitoBatch, type ImportReport } from "@/shared/orders";

// Связь с расширением «HUB BRO — заказы Авито» (папка extension/) и приём пачек заказов.
// Нужна заказам и настройкам, поэтому в shared. Описание — docs/EXTENSION.md.

/**
 * Актуальная версия расширения — та, что в `extension/manifest.json`. Меняется вместе с ним (и с файлом
 * `extension/ВЕРСИЯ-x.y.z.txt`). Расширение старее — кабинет просит обновить.
 */
export const EXTENSION_VERSION = "0.3.2";

/** «0.3.0» старее «0.3.2»? */
export function isOlderVersion(version: string, than = EXTENSION_VERSION): boolean {
  const a = version.split(".").map(Number);
  const b = than.split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d < 0;
  }
  return false;
}

/** «Расширение 0.3.0 устарело — актуальная 0.3.2…», или пусто, если версия свежая (или расширения нет). */
export function outdatedNote(version: string | undefined): string {
  if (!version || !isOlderVersion(version)) return "";
  return `Расширение ${version} устарело — актуальная ${EXTENSION_VERSION}: подтяните проект (git pull в папке HUB-Bro) и нажмите «Обновить» у расширения в chrome://extensions, потом обновите эту страницу`;
}

/** Настройки сверки — живут в расширении, меняются из кабинета (Настройки → Расширение Авито). */
export type AvitoSyncSettings = {
  /** Сверять самим раз в `intervalMin` минут (chrome.alarms в фоне расширения). */
  autoSync: boolean;
  intervalMin: number;
  /** Сколько карточек заказов дочитывать за прогон. */
  cardsPerRun: number;
};

export type AvitoRunStats = { requests: number; limited: number; waitedSec: number; secs?: number };

/** Последний прогон сверки в расширении. */
export type AvitoLastRun = {
  at: string;
  /** auto — сама по будильнику, hub — кнопка в кабинете, avito — кнопка на плашке Авито. */
  trigger: "auto" | "hub" | "avito";
  /** worker — из фона расширения, tab — во вкладке Авито. */
  transport?: "worker" | "tab";
  ok: boolean;
  /** Пропустили: фон не пустили к Авито, а вкладки Авито нет. */
  skipped?: boolean;
  error?: string;
  stats?: AvitoRunStats;
  account?: string;
  orders?: number;
  cardsRead?: number;
  cardsLeft?: number;
  /** 0.3.2+: сколько заказов взяли из архива Авито (если в этот прогон читали архив). */
  archived?: number;
};

export type AvitoDayStats = { runs: number; requests: number; limited: number; waitedSec: number; cards: number; cardsLeft?: number };

/** Что расширение (0.3.0+) рассказывает о сверке. */
export type AvitoExtStatus = {
  settings: AvitoSyncSettings;
  last: AvitoLastRun | null;
  /** Счётчики по дням, ключ YYYY-MM-DD, до 14 дней. */
  days: Record<string, AvitoDayStats>;
  running: { trigger: string; startedAt: string; progress?: string } | null;
  /** Когда следующая автосверка, ISO. */
  nextAt: string | null;
  /** 0.3.2+: когда последний раз сверили архив Авито целиком, ISO; null — ещё не сверяли. */
  archiveAt?: string | null;
};

export type AvitoLink = {
  /** Версия расширения; нет — расширение не отвечает (не установлено или выключено). */
  version?: string;
  collecting: boolean;
  progress?: string;
  error?: string;
  /** Итог последнего приёма. */
  last?: ImportReport & { at: string };
  /** Статус сверки и счётчики из расширения; нет — расширение старее 0.3.0. */
  status?: AvitoExtStatus;
};

let state: AvitoLink = { collecting: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<AvitoLink>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export const useAvitoLink = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );

const toExt = (msg: Record<string, unknown>) => window.postMessage({ source: "hubbro-page", ...msg }, location.origin);

/** Принимает пачку и сливает с заказами без дублей. */
export function importAvitoBatch(batch: AvitoBatch): ImportReport {
  let report!: ImportReport;
  ordersStore.set((orders) => {
    const merged = mergeAvitoBatch(orders, batch);
    report = merged.report;
    return merged.orders;
  });
  set({ last: { ...report, at: new Date().toISOString() }, collecting: false, progress: undefined, error: undefined });
  return report;
}

/** Вставка из буфера: текст, который скопировала кнопка «Скопировать» на странице Авито. */
export function importAvitoText(text: string): ImportReport | string {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return "Это не заказы из расширения — скопируйте ещё раз кнопкой «Скопировать» на странице Авито";
  }
  const batch = parseAvitoBatch(data);
  if (!batch) return "Это не заказы из расширения — скопируйте ещё раз кнопкой «Скопировать» на странице Авито";
  return importAvitoBatch(batch);
}

/** Меняет настройки сверки в расширении; оно ответит новым статусом. */
export function saveAvitoSyncSettings(patch: Partial<AvitoSyncSettings>) {
  if (!state.status) return;
  set({ status: { ...state.status, settings: { ...state.status.settings, ...patch } } });
  toExt({ type: "settings", settings: patch });
}

/**
 * Кнопка «Подтянуть из Авито»: расширение делает полную сверку с кабинетом Авито и пришлёт пачку.
 * `archive` — кнопка «Сверить с архивом»: архив Авито читается сразу, а не раз в сутки.
 */
export function collectFromAvito({ archive = false }: { archive?: boolean } = {}) {
  if (!state.version) {
    set({ error: "Расширение не отвечает — установите его (Настройки → Расширение Авито)" });
    return;
  }
  set({ collecting: true, progress: "Открываю Авито…", error: undefined });
  toExt({ type: "collect", ...(archive ? { archive: true } : {}) });
}

/** Слушает расширение. Вызывается один раз при старте приложения. */
export function startAvitoBridge() {
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin || e.data?.source !== "hubbro-ext") return;
    const msg = e.data;
    if (msg.type === "ready") set({ version: msg.version });
    else if (msg.type === "status") set({ status: msg.status });
    else if (msg.type === "progress") set({ progress: msg.text });
    else if (msg.type === "error") set({ collecting: false, progress: undefined, error: msg.message });
    else if (msg.type === "batch") {
      const batch = parseAvitoBatch(msg.batch);
      if (batch) importAvitoBatch(batch);
      toExt({ type: "ack", id: msg.id });
    }
  });
  // В ответ расширение скажет «ready» и отдаст пачку, которая ждала, пока кабинет был закрыт.
  toExt({ type: "hello" });
}

/** «BRO x BRO SHOP: 5 новых, 12 обновлено, 3 без изменений». */
export function reportSummary(r: ImportReport): string {
  const archive = r.fromArchive ? ` · из архива Авито ${r.fromArchive}` : "";
  return `${r.account}: ${r.added} новых, ${r.updated} обновлено, ${r.unchanged} без изменений${archive}`;
}

/** Что взяли не так, как обычно, — по строке на случай. */
export function reportWarnings(r: ImportReport): string[] {
  const list = (items: string[]) => (items.length > 3 ? `${items.slice(0, 3).join(", ")} и ещё ${items.length - 3}` : items.join(", "));
  return [
    r.skipped.length ? `Не взяли — служба, которой у нас нет: ${list(r.skipped)}` : "",
    r.unknownStatus.length ? `Незнакомый статус Авито, статус не меняли: ${list(r.unknownStatus)}` : "",
    r.multiItem.length ? `Несколько товаров в заказе (у нас одна джинса): ${list(r.multiItem)}` : "",
    r.stopped ? `Карточки остановились раньше: ${r.stopped}` : "",
    r.archiveNoDate ? `Из архива не завели ${r.archiveNoDate}: нет даты заказа, придут со следующей сверкой архива` : "",
  ].filter(Boolean);
}

/** Тихая строка под итогом: сколько карточек ещё дочитывается фоном. */
export function reportQueue(r: ImportReport): string {
  return r.missingDetails ? `Карточки заказов (цена, объявление, номер отправления) дочитываются фоном: осталось ${r.missingDetails}` : "";
}

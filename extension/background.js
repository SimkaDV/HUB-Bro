// Фон расширения: полная сверка с Авито по кнопке и сама раз в N минут (chrome.alarms), передача пачек в кабинет
// HUB BRO, счётчики запросов. Описание — docs/EXTENSION.md.

importScripts("avito/collect.js");
const hub = globalThis.__hubbro;

// Где открыт кабинет: сайт на Vercel и дев-сервер. Тот же список — в manifest.json (host_permissions, content_scripts).
const HUB_URLS = ["https://hub-bro.vercel.app/*", "http://localhost:5173/*"];
const AVITO_URLS = ["https://www.avito.ru/*", "https://m.avito.ru/*"];
const ALARM = "sync";
/** Фон не пустили к Авито, а вкладка смогла — столько не пробуем из фона, сразу идём во вкладку. */
const WORKER_OFF_MS = 6 * 3600 * 1000;
/** Сколько дней храним счётчики. */
const KEEP_DAYS = 14;

const hubTabs = () => chrome.tabs.query({ url: HUB_URLS });

/** Отправляет во все вкладки по маске. Возвращает, сколько вкладок приняли. */
async function toTabs(urls, message) {
  let delivered = 0;
  for (const tab of await chrome.tabs.query({ url: urls })) {
    try {
      await chrome.tabs.sendMessage(tab.id, message);
      delivered += 1;
    } catch {
      // Вкладка ещё грузится или без нашего скрипта — пачка дождётся в pending.
    }
  }
  return delivered;
}
const toHub = (message) => toTabs(HUB_URLS, message);

/**
 * Пачка ждёт в pending, пока кабинет не подтвердит, что принял её. Новая пачка заменяет старую — в ней все заказы,
 * кроме архива (он не в каждой сверке): архивные заказы из неподтверждённой пачки переносим в новую.
 */
async function deliver(batch) {
  const id = `${batch.collectedAt}-${batch.account.id}`;
  const { pending } = await chrome.storage.local.get("pending");
  if (pending?.batch?.account?.id === batch.account.id) {
    const have = new Set(batch.orders.map((o) => o.orderId));
    const carry = pending.batch.orders.filter((o) => o.archived && !have.has(o.orderId));
    if (carry.length) batch = { ...batch, orders: [...batch.orders, ...carry] };
  }
  await chrome.storage.local.set({ pending: { id, batch } });
  return toHub({ type: "batch", id, batch });
}

function waitLoaded(tabId) {
  return new Promise((resolve) => {
    const listener = (id, info) => {
      if (id === tabId && info.status === "complete") {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

// ---------- Счётчики и статус ----------

const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD по местному времени

async function readStats() {
  return (await chrome.storage.local.get("stats")).stats ?? { days: {}, last: null };
}

/** Записывает прогон: счётчики дня и «последний прогон». */
async function record(last) {
  const stats = await readStats();
  const day = today();
  const d = stats.days[day] ?? { runs: 0, requests: 0, limited: 0, waitedSec: 0, cards: 0 };
  const s = last.stats ?? {};
  stats.days[day] = {
    runs: d.runs + (last.skipped ? 0 : 1),
    requests: d.requests + (s.requests ?? 0),
    limited: d.limited + (s.limited ?? 0),
    waitedSec: d.waitedSec + (s.waitedSec ?? 0),
    cards: d.cards + (last.cardsRead ?? 0),
    ...(last.cardsLeft !== undefined ? { cardsLeft: last.cardsLeft } : d.cardsLeft !== undefined ? { cardsLeft: d.cardsLeft } : {}),
  };
  const keep = Object.keys(stats.days).sort().slice(-KEEP_DAYS);
  stats.days = Object.fromEntries(keep.map((k) => [k, stats.days[k]]));
  stats.last = last;
  await chrome.storage.local.set({ stats });
}

let running = null; // { trigger, startedAt, progress }

/** Всё, что кабинет показывает в Настройки → Расширение Авито. */
async function status() {
  const stats = await readStats();
  const alarm = chrome.alarms ? await chrome.alarms.get(ALARM) : null;
  return {
    settings: await hub.settings(),
    last: stats.last,
    days: stats.days,
    running: running ? { trigger: running.trigger, startedAt: running.startedAt, progress: running.progress } : null,
    nextAt: alarm ? new Date(alarm.scheduledTime).toISOString() : null,
    archiveAt: await hub.archiveAt(),
  };
}

async function broadcastStatus() {
  const s = await status();
  await toHub({ type: "status", status: s });
  await toTabs(AVITO_URLS, { type: "status", status: s });
}

// ---------- Сверка ----------

/** Пока идёт сверка в фоне, держим service worker живым (Chrome усыпляет его после 30 с без событий). */
async function keepAlive(work) {
  const timer = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}

/** Сверка во вкладке Авито: там точно есть вход продавца. */
async function syncInTab(tab, opts) {
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["avito/collect.js"] });
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [opts],
    func: (o) => globalThis.__hubbro.sync(o, (text) => chrome.runtime.sendMessage({ type: "progress", text })),
  });
  return result ?? { ok: false, error: "Сверка не вернула ответ" };
}

/**
 * Полная сверка. `trigger`: "auto" — по будильнику, "hub" — кнопка в кабинете, "avito" — кнопка на плашке Авито.
 * Сначала из фона (fetch с куками avito.ru); Авито не пустил — во вкладке Авито. Вкладки нет: по кнопке из
 * кабинета откроем фоном и закроем, по будильнику — пропуск со статусом «Откройте вкладку Авито».
 * `archive`: «auto» — архив раз в сутки, «force» — кнопка «Сверить с архивом» в кабинете.
 */
async function runSync(trigger, archive = "auto") {
  // Уже идёт (например, по будильнику) — её пачка и так придёт в кабинет.
  if (running) return { ok: true, already: true };
  running = { trigger, startedAt: new Date().toISOString(), progress: "Начинаю сверку…" };
  const startedAt = running.startedAt;
  const progress = (text) => {
    if (running) running.progress = text;
    toHub({ type: "progress", text });
    toTabs(AVITO_URLS, { type: "progress", text });
  };
  await broadcastStatus();

  let opened = null;
  let last;
  try {
    const opts = { cardsPerRun: (await hub.settings()).cardsPerRun, archive };
    const { workerOffUntil = 0 } = await chrome.storage.local.get("workerOffUntil");
    let result = null;
    let transport = "worker";
    let workerAuthFailed = false;

    if (Date.now() >= workerOffUntil) {
      result = await keepAlive(() => hub.sync({ ...opts, probe: true }, progress));
      if (!result.ok && result.auth) workerAuthFailed = true;
    }

    if (!result || workerAuthFailed) {
      const workerStats = result?.stats;
      transport = "tab";
      let [tab] = await chrome.tabs.query({ url: AVITO_URLS });
      if (!tab && trigger !== "auto") {
        progress("Открываю Авито…");
        tab = opened = await chrome.tabs.create({ url: "https://www.avito.ru/orders", active: false });
        await waitLoaded(tab.id);
      }
      if (!tab) {
        last = {
          at: new Date().toISOString(),
          startedAt,
          trigger,
          transport,
          ok: false,
          skipped: true,
          error: "Откройте вкладку Авито",
          stats: workerStats,
        };
        return { ok: false, error: last.error };
      }
      result = await syncInTab(tab, opts);
      if (workerStats) result.stats = addStats(result.stats, workerStats);
      // Фон не пустили, а вкладка смогла — какое-то время не тратим запрос на попытку из фона.
      if (workerAuthFailed && result.ok) await chrome.storage.local.set({ workerOffUntil: Date.now() + WORKER_OFF_MS });
    }

    last = {
      at: new Date().toISOString(),
      startedAt,
      trigger,
      transport,
      ok: result.ok,
      error: result.ok ? result.batch.stopped : result.error,
      stats: result.stats,
      ...(result.ok
        ? {
            orders: result.batch.orders.length,
            cardsRead: result.cardsRead,
            cardsLeft: result.cardsLeft,
            account: result.batch.account.name,
            ...(result.archived ? { archived: result.archived } : {}),
          }
        : {}),
    };
    if (!result.ok) return { ok: false, error: result.error };
    const delivered = await deliver(result.batch);
    return { ok: true, count: result.batch.orders.length, delivered };
  } catch (e) {
    last = { at: new Date().toISOString(), startedAt, trigger, ok: false, error: `Ошибка: ${e?.message ?? e}` };
    return { ok: false, error: last.error };
  } finally {
    running = null;
    if (opened) chrome.tabs.remove(opened.id).catch(() => {});
    if (last) await record(last);
    await broadcastStatus();
  }
}

function addStats(a = {}, b = {}) {
  return {
    requests: (a.requests ?? 0) + (b.requests ?? 0),
    limited: (a.limited ?? 0) + (b.limited ?? 0),
    waitedSec: (a.waitedSec ?? 0) + (b.waitedSec ?? 0),
    secs: (a.secs ?? 0) + (b.secs ?? 0),
  };
}

// ---------- Будильник ----------

async function schedule() {
  // Нет chrome.alarms — Chrome запустил фон со старым манифестом без разрешения `alarms` (обновили файлы, но не
  // перезагрузили расширение). Не падаем: кнопки работают, автосверки нет, пока не нажмут «Обновить».
  if (!chrome.alarms) return;
  const s = await hub.settings();
  const alarm = await chrome.alarms.get(ALARM);
  if (!s.autoSync) {
    if (alarm) await chrome.alarms.clear(ALARM);
    return;
  }
  if (alarm && alarm.periodInMinutes === s.intervalMin) return;
  await chrome.alarms.create(ALARM, { delayInMinutes: s.intervalMin, periodInMinutes: s.intervalMin });
}

chrome.runtime.onInstalled.addListener(() => schedule());
chrome.runtime.onStartup.addListener(() => schedule());
chrome.alarms?.onAlarm.addListener((a) => {
  if (a.name === ALARM) runSync("auto");
});

// ---------- Сообщения от кабинета (hub.js) и плашки Авито (button.js) ----------

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    switch (msg?.type) {
      case "progress":
        // Из вкладки Авито, где идёт сверка.
        if (running) running.progress = msg.text;
        await toHub({ type: "progress", text: msg.text });
        await toTabs(AVITO_URLS, { type: "progress", text: msg.text });
        return {};
      case "collect":
        return runSync(msg.trigger === "avito" ? "avito" : "hub", msg.archive ? "force" : "auto");
      case "status":
        return status();
      case "settings": {
        await hub.saveSettings(msg.settings ?? {});
        await schedule();
        await broadcastStatus();
        return status();
      }
      case "pending":
        return (await chrome.storage.local.get("pending")).pending ?? null;
      case "ack": {
        const { pending } = await chrome.storage.local.get("pending");
        if (pending?.id === msg.id) await chrome.storage.local.remove("pending");
        return {};
      }
      default:
        return {};
    }
  })().then(reply);
  return true;
});

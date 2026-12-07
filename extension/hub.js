// Мост между кабинетом HUB BRO (hub-bro.vercel.app или localhost) и фоном расширения: window.postMessage ⇄ chrome.runtime.
// Кабинет пишет { source: "hubbro-page", type }, расширение отвечает { source: "hubbro-ext", type }.
//
// Расширение обновили или перезагрузили, а вкладка кабинета осталась открытой — этот скрипт в ней «осиротел»:
// chrome.runtime больше не работает («Extension context invalidated»). Тогда один раз говорим кабинету «обновите
// страницу» и отключаемся. Chrome сам скрипт в открытые вкладки не подкладывает — нужна перезагрузка страницы.

const VERSION = chrome.runtime.getManifest().version;
const toPage = (msg) => window.postMessage({ source: "hubbro-ext", ...msg }, location.origin);

class Stale extends Error {}
const alive = () => Boolean(globalThis.chrome?.runtime?.id);

async function ask(msg) {
  if (!alive()) throw new Stale();
  try {
    return await chrome.runtime.sendMessage(msg);
  } catch (e) {
    if (!alive() || /context invalidated/i.test(String(e?.message))) throw new Stale();
    throw e;
  }
}

let stale = false;
function goStale() {
  if (stale) return;
  stale = true;
  window.removeEventListener("message", onPage);
  toPage({ type: "error", stale: true, message: "Расширение обновили — обновите страницу кабинета" });
}

async function sendPending() {
  const pending = await ask({ type: "pending" });
  if (pending) toPage({ type: "batch", id: pending.id, batch: pending.batch });
}

async function sendStatus() {
  toPage({ type: "status", status: await ask({ type: "status" }) });
}

async function onPage(e) {
  if (e.source !== window || e.origin !== location.origin || e.data?.source !== "hubbro-page") return;
  try {
    switch (e.data.type) {
      case "hello":
        toPage({ type: "ready", version: VERSION });
        await sendStatus();
        await sendPending();
        break;
      case "collect": {
        const result = await ask({ type: "collect", trigger: "hub", archive: Boolean(e.data.archive) });
        if (!result?.ok) toPage({ type: "error", message: result?.error ?? "Расширение не ответило" });
        break;
      }
      case "settings":
        toPage({ type: "status", status: await ask({ type: "settings", settings: e.data.settings }) });
        break;
      case "ack":
        await ask({ type: "ack", id: e.data.id });
        break;
    }
  } catch (err) {
    if (err instanceof Stale) goStale();
    else toPage({ type: "error", message: `Расширение: ${err?.message ?? err}` });
  }
}

window.addEventListener("message", onPage);

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "batch" || msg?.type === "progress" || msg?.type === "status") toPage(msg);
});

// Кабинет мог загрузиться раньше скрипта — объявляемся сами.
toPage({ type: "ready", version: VERSION });

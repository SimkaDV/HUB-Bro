// Мост между кабинетом HUB BRO (hub-bro.vercel.app или localhost) и фоном расширения: window.postMessage ⇄ chrome.runtime.
// Кабинет пишет { source: "hubbro-page", type }, расширение отвечает { source: "hubbro-ext", type }.

const VERSION = chrome.runtime.getManifest().version;
const toPage = (msg) => window.postMessage({ source: "hubbro-ext", ...msg }, location.origin);

async function sendPending() {
  const pending = await chrome.runtime.sendMessage({ type: "pending" });
  if (pending) toPage({ type: "batch", id: pending.id, batch: pending.batch });
}

async function sendStatus() {
  toPage({ type: "status", status: await chrome.runtime.sendMessage({ type: "status" }) });
}

window.addEventListener("message", async (e) => {
  if (e.source !== window || e.origin !== location.origin || e.data?.source !== "hubbro-page") return;
  switch (e.data.type) {
    case "hello":
      toPage({ type: "ready", version: VERSION });
      await sendStatus();
      await sendPending();
      break;
    case "collect": {
      const result = await chrome.runtime.sendMessage({ type: "collect", trigger: "hub", archive: Boolean(e.data.archive) });
      if (!result?.ok) toPage({ type: "error", message: result?.error ?? "Расширение не ответило" });
      break;
    }
    case "settings":
      toPage({ type: "status", status: await chrome.runtime.sendMessage({ type: "settings", settings: e.data.settings }) });
      break;
    case "ack":
      await chrome.runtime.sendMessage({ type: "ack", id: e.data.id });
      break;
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "batch" || msg?.type === "progress" || msg?.type === "status") toPage(msg);
});

// Кабинет мог загрузиться раньше скрипта — объявляемся сами.
toPage({ type: "ready", version: VERSION });

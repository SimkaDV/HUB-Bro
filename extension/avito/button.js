// Плашка HUB BRO на странице заказов Авито: статус сверки и одна кнопка «Сверить сейчас». Настройки сверки —
// в кабинете (Настройки → Расширение Авито). Пока кабинет не открыт — ссылка «скопировать пачку» (запасной путь).
// Описание — docs/EXTENSION.md.

(async () => {
  if (document.getElementById("hubbro-panel")) return;

  const el = (tag, css, text) => {
    const n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const BTN = "padding:8px 12px;border:none;border-radius:10px;background:#fff;color:#1c1c1c;font:inherit;font-weight:600;cursor:pointer";
  const LINK = "padding:0;border:none;background:none;color:#fff;opacity:.7;font:inherit;font-size:12px;text-decoration:underline;cursor:pointer";

  const panel = el(
    "div",
    "position:fixed;right:16px;bottom:16px;z-index:2147483647;width:280px;padding:12px;border-radius:16px;background:#1c1c1c;color:#fff;font:14px/1.35 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.25)",
  );
  panel.id = "hubbro-panel";
  const title = el("div", "font-weight:700", "HUB BRO");
  const status = el("div", "margin-top:6px;opacity:.85");
  const row = el("div", "display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px");
  const button = el("button", BTN, "Сверить сейчас");
  const copy = el("button", LINK + ";display:none", "скопировать пачку");
  row.append(button, copy);
  panel.append(title, status, row);
  document.body.append(panel);

  // Расширение обновили, а страница Авито осталась открытой — chrome.runtime больше не работает.
  const STALE = "Расширение обновили — обновите страницу";
  const alive = () => Boolean(globalThis.chrome?.runtime?.id);
  async function ask(msg) {
    if (!alive()) throw new Error(STALE);
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch (e) {
      throw new Error(!alive() || /context invalidated/i.test(String(e?.message)) ? STALE : String(e?.message ?? e));
    }
  }
  const fail = (e) => {
    status.textContent = e.message;
    button.disabled = !alive();
  };

  const time = (iso) => new Date(iso).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });

  function show(s) {
    if (!s) return;
    if (s.running) {
      button.disabled = true;
      status.textContent = s.running.progress ?? "Сверяю…";
      return;
    }
    button.disabled = false;
    const l = s.last;
    const lines = [];
    if (!l) lines.push("Ещё не сверяли");
    else if (l.ok) {
      if (l.account) title.textContent = `HUB BRO · ${l.account}`;
      lines.push(`Сверено в ${time(l.at)}: ${l.orders} заказов`);
      if (l.cardsLeft) lines.push(`карточек в очереди ${l.cardsLeft}`);
    } else lines.push(`${time(l.at)}: ${l.error}`);
    lines.push(s.settings?.autoSync && s.nextAt ? `дальше сама в ${time(s.nextAt)}` : "автосверка выключена");
    status.textContent = lines.join(" · ");
  }

  async function refresh() {
    show(await ask({ type: "status" }));
    const pending = await ask({ type: "pending" });
    copy.style.display = pending ? "" : "none";
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "progress") {
      button.disabled = true;
      status.textContent = msg.text;
    } else if (msg?.type === "status") {
      show(msg.status);
      ask({ type: "pending" })
        .then((p) => (copy.style.display = p ? "" : "none"))
        .catch(fail);
    }
  });

  button.addEventListener("click", async () => {
    button.disabled = true;
    status.textContent = "Начинаю сверку…";
    let r;
    try {
      r = await ask({ type: "collect", trigger: "avito" });
    } catch (e) {
      fail(e);
      return;
    }
    if (r && !r.ok) status.textContent = r.error;
    else if (r?.ok && !r.already)
      status.textContent = r.delivered ? `Сверено: ${r.count} заказов, передано в кабинет` : `Сверено: ${r.count}. Кабинет не открыт — передам, когда откроете`;
    copy.style.display = r?.ok && !r.delivered && !r.already ? "" : copy.style.display;
    button.disabled = false;
  });

  copy.addEventListener("click", async () => {
    let pending;
    try {
      pending = await ask({ type: "pending" });
    } catch (e) {
      fail(e);
      return;
    }
    if (!pending) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(pending.batch));
      status.textContent = "Скопировано. Вставьте в кабинете: Настройки → Расширение Авито";
    } catch {
      status.textContent = "Не получилось скопировать";
    }
  });

  refresh().catch(fail);
})();

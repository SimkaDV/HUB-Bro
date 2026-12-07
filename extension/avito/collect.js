// Полная сверка заказов с кабинетом Авито. Ходит во внутренний JSON сайта (тот же, что грузит страница заказов)
// под входом продавца. Работает в двух местах: в фоне расширения (importScripts, запросы на https://www.avito.ru)
// и во вкладке Авито (executeScript, запросы с той же страницы). Описание — docs/EXTENSION.md.
//
// Прогон: аккаунт → весь список продаж страницами по 50 до hasMore: false → раз в сутки (или по кнопке) архив
// с карточками новых архивных → порция карточек из очереди → пачка со всеми заказами. Кабинет сливает пачку без дублей (web/src/shared/orders/avitoImport.ts).

if (!globalThis.__hubbro) {
  /** Во вкладке Авито — относительные адреса, в фоне расширения — полные. */
  const BASE = /(^|\.)avito\.ru$/.test(globalThis.location?.hostname ?? "") ? "" : "https://www.avito.ru";

  const DEFAULT_SETTINGS = { autoSync: true, intervalMin: 10, cardsPerRun: 20 };
  const LIMITS = { intervalMin: [5, 120], cardsPerRun: [0, 100] };

  const PAGE_SIZE = 50;
  /** Предохранитель: 60 × 50 = 3000 заказов. Сейчас ~20 страниц. */
  const MAX_PAGES = 60;
  /** Темп: пауза перед каждым запросом. После 429 до конца прогона идём вдвое медленнее (до ×4). */
  const PAUSE_MS = { list: 700, card: 1200, account: 0 };
  const RETRY_MS = [10000, 30000, 60000];
  /** Закрытые у Авито: карточка больше не меняется — кэш навсегда. */
  const CLOSED = ["accepted", "canceled", "canceled_by_buyer", "voided", "returned"];
  /** Карточка нужна, пока у заказа нет номера отправления и его можно отправить. */
  const NEED_DISPATCH = ["confirmed", "waiting_confirmation"];
  /** Номер отправления Авито выдаёт не сразу — без него перечитываем карточку не чаще раза в 30 минут. */
  const RECHECK_MS = 30 * 60 * 1000;
  /** Карточка не разобралась — пробуем снова через сутки, сверку не останавливаем. */
  const ERROR_RETRY_MS = 24 * 3600 * 1000;
  /**
   * Архив (`/web/1/orders/archived`): туда Авито уносит заказы старше ~2 месяцев из основного списка. Новых там
   * немного в день, поэтому сами читаем его раз в сутки, по кнопке «Сверить с архивом» — сразу.
   */
  const ARCHIVE_EVERY_MS = 24 * 3600 * 1000;
  /** Версия записи кэша: 2 — с комиссией и скидкой. Старые записи перечитываются в последнюю очередь. */
  const CARD_V = 2;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  class CollectError extends Error {}
  class RateLimited extends CollectError {}
  /** Нет входа в Авито (или Авито не пустил запрос из фона) — во вкладке может получиться. */
  class AuthError extends CollectError {}
  /** Карточка одного заказа не разобралась — пропускаем заказ, а не всю сверку. */
  class CardShapeError extends CollectError {}

  /** `probe` — прогон из фона: 429 или «нет входа» на первом запросе значит «фон не пустили», ждать не будем. */
  function newRun(onProgress, probe = false) {
    return { started: Date.now(), slow: 1, log: [], waited: 0, progress: onProgress, probe };
  }

  async function getJson(run, kind, path) {
    for (let attempt = 0; ; attempt++) {
      await sleep(PAUSE_MS[kind] * run.slow);
      let res;
      try {
        res = await fetch(BASE + path, { credentials: "include", headers: { accept: "application/json" } });
      } catch {
        throw new CollectError("Нет связи с Авито");
      }
      const retryAfter = res.headers.get("retry-after");
      run.log.push({ t: Date.now() - run.started, kind, status: res.status, ...(retryAfter ? { retryAfter } : {}) });
      if (res.status === 429 && run.probe && kind === "account") {
        throw new AuthError("Авито не пустил запрос из фона (429)");
      }
      if (res.status === 429) {
        run.slow = Math.min(run.slow * 2, 4);
        if (attempt >= RETRY_MS.length) throw new RateLimited("Авито просит паузу (429) — продолжим в следующий раз");
        const wait = Number(retryAfter) > 0 ? Math.min(Number(retryAfter) * 1000, 120000) : RETRY_MS[attempt];
        run.progress(`Авито просит подождать — жду ${Math.round(wait / 1000)} с…`);
        run.waited += wait;
        await sleep(wait);
        continue;
      }
      if (res.status === 401 || res.status === 403) throw new AuthError("Войдите в Авито");
      if (!res.ok) throw new CollectError(`Авито ответил ${res.status}`);
      try {
        return await res.json();
      } catch {
        // Вместо JSON пришла страница — значит, входа нет (или Авито показал проверку).
        throw new AuthError("Войдите в Авито");
      }
    }
  }

  async function account(run) {
    const j = await getJson(run, "account", "/web/1/profiles/list?limit=3&withEntities=true");
    const p = j?.result?.profiles?.find((x) => x.isCurrent);
    if (!p) throw new AuthError("Не понял, какой аккаунт Авито открыт — войдите в Авито");
    return { id: String(p.profileId), name: p.name };
  }

  /** Весь список продаж, без фильтра статуса и без ограничения по датам. */
  async function listAll(run) {
    const out = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      run.progress(`Список заказов: страница ${page}`);
      const j = await getJson(run, "list", `/web/1/orders?page=${page}&limit=${PAGE_SIZE}&action=sell`);
      if (!Array.isArray(j?.orders)) throw new CollectError("Авито поменял страницу заказов — обновите расширение");
      out.push(...j.orders.filter((o) => o.userKind === "seller"));
      if (!j.hasMore) return { orders: out, complete: true };
    }
    return { orders: out, complete: false };
  }

  /**
   * Архив страницами по 50 до пустой страницы: `hasMore` у него нет, без `page` и `limit` Авито отвечает 400.
   * `createdAt` в архиве — день переезда в архив, а не заказа: настоящая дата — в карточке (`orderedOn`).
   */
  async function listArchive(run) {
    const out = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      run.progress(`Архив заказов: страница ${page}`);
      const j = await getJson(run, "list", `/web/1/orders/archived?action=sell&page=${page}&limit=${PAGE_SIZE}`);
      if (!Array.isArray(j?.orders)) throw new CollectError("Авито поменял архив заказов — обновите расширение");
      // `userKind` в архиве нет; если появится — берём только продажи.
      out.push(...j.orders.filter((o) => !o.userKind || o.userKind === "seller"));
      if (j.orders.length < PAGE_SIZE) return { orders: out, complete: true };
    }
    return { orders: out, complete: false };
  }

  /** Ищет в ответе карточки объект с полем `key`, у которого есть `inner` (или непустой массив). */
  function findWith(obj, key, inner) {
    const stack = [obj];
    while (stack.length) {
      const o = stack.pop();
      if (!o || typeof o !== "object") continue;
      const v = o[key];
      if (v && typeof v === "object" && (inner ? v[inner] !== undefined : !Array.isArray(v) || v.length > 0)) return v;
      for (const k in o) stack.push(o[k]);
    }
    return undefined;
  }

  /** Сумма из ответа Авито: число, «1 890 ₽», «−151 ₽» или объект вида { value: 1890 }. Знак отбрасываем. */
  function amount(v) {
    if (typeof v === "number") return v > 0 ? v : undefined;
    if (typeof v === "string") {
      const n = Number(v.replace(/[^\d.,]/g, "").replace(",", "."));
      return n > 0 ? n : undefined;
    }
    if (v && typeof v === "object") {
      for (const k of ["value", "price", "amount", "raw", "formatted", "text"]) {
        const n = amount(v[k]);
        if (n) return n;
      }
    }
    return undefined;
  }

  /**
   * Из чего сложилась сумма (`priceBlock.priceList`): строки `{ title, value, valueType }`. Комиссия — строка
   * «Комиссия за продажу с Авито Доставкой 8%», скидка — все остальные отрицательные строки («Распродажа», «Скидка»).
   */
  function priceParts(j) {
    const list = findWith(j, "priceList");
    if (!Array.isArray(list)) return {};
    let commission;
    let discount;
    for (const row of list) {
      const title = String(row?.title ?? "");
      const n = amount(row?.value);
      if (!n) continue;
      if (/комисси/i.test(title)) commission = (commission ?? 0) + n;
      else if (row?.valueType === "negative" || /^[−-]/.test(String(row?.value ?? "").trim())) discount = (discount ?? 0) + n;
    }
    return { commission, discount };
  }

  async function card(run, orderId) {
    const j = await getJson(
      run,
      "card",
      `/web/2/profile/order?referenceID=${orderId}&templateVersion=0&srcp=orders_list&location=Europe%2FMoscow`,
    );
    const main = j?.result?.content?.main?.params;
    if (!main || !Array.isArray(main.items)) throw new CardShapeError("Авито поменял карточку заказа — обновите расширение");
    const delivery = findWith(j, "deliveryInfo", "sellerDispatchNumber");
    // «27 сентября» — когда заказали, без года и времени. Нужно архивным заказам.
    const orderedOn = findWith(j, "eventsDates", "orderCreated")?.orderCreated;
    return {
      items: main.items.map((i) => ({
        itemId: String(i.itemId),
        title: i.title,
        price: amount(i.price) ?? i.price,
        oldPrice: amount(i.oldPrice),
        quantity: i.quantity,
      })),
      dispatchNumber: delivery?.sellerDispatchNumber?.original || undefined,
      shipBy: delivery?.sellerSendTill || undefined,
      ...(typeof orderedOn === "string" && orderedOn ? { orderedOn } : {}),
      ...priceParts(j),
    };
  }

  /**
   * Нужна ли карточка и насколько срочно (меньше — раньше). null — не нужна.
   * 0 — ждёт отправки без номера отправления; 1 — активный без карточки; 2 — закрытый без карточки;
   * 3 — карточка не разобралась сутки назад; 4 — карточка старого формата (без комиссии).
   */
  function cardNeed(o, c, now) {
    const status = o.status?.value;
    if (!c) return CLOSED.includes(status) ? 2 : 1;
    if (c.error) return now - (c.checkedAt ?? 0) > ERROR_RETRY_MS ? 3 : null;
    // Самовывоз от продавца (`cnc`): номера отправления нет и не будет — ради него не перечитываем.
    if (NEED_DISPATCH.includes(status) && !c.dispatchNumber && o.provider?.value !== "cnc") return now - (c.checkedAt ?? 0) >= RECHECK_MS ? 0 : null;
    if ((c.v ?? 1) < CARD_V) return 4;
    return null;
  }

  function summary(run) {
    return {
      requests: run.log.length,
      limited: run.log.filter((r) => r.status === 429).length,
      waitedSec: Math.round(run.waited / 1000),
      secs: Math.round((Date.now() - run.started) / 1000),
    };
  }

  async function saveJournal(run, what) {
    await chrome.storage.local.set({ journal: { what, at: new Date().toISOString(), ...summary(run), log: run.log } });
  }

  /** Убираем из кэша служебное: в пачку идут только поля заказа. */
  const cardFields = (c) => {
    if (!c || c.error) return {};
    const { checkedAt: _c, v: _v, error: _e, ...rest } = c;
    return rest;
  };

  /**
   * Полная сверка. `cardsPerRun` — сколько карточек читать за прогон (остальные — в следующие); `probe` — из фона;
   * `archive` — «auto» (раз в сутки), «force» (кнопка «Сверить с архивом») или false.
   * Ответ: `{ ok, batch, stats, cardsRead, cardsLeft, archived? }` или `{ ok: false, error, auth?, stats }`.
   */
  async function sync({ cardsPerRun = DEFAULT_SETTINGS.cardsPerRun, probe = false, archive = "auto" } = {}, onProgress = () => {}) {
    const run = newRun(onProgress, probe);
    try {
      const acc = await account(run);
      const { orders: list, complete } = await listAll(run);

      const key = `details.${acc.id}`;
      const cache = (await chrome.storage.local.get(key))[key] ?? {};
      const now = Date.now();

      // Архив: только заказы, которых нет в основном списке. Карточку читаем каждому новому архивному сразу —
      // без неё нет даты заказа, а кабинет без даты архивный заказ не заводит. Карточки закрытых кэшируются навсегда.
      let archived = [];
      let stopped = "";
      let read = 0;
      const { archiveAt = 0 } = await chrome.storage.local.get("archiveAt");
      if (archive === "force" || (archive === "auto" && now - archiveAt >= ARCHIVE_EVERY_MS)) {
        const inList = new Set(list.map((o) => o.orderId));
        const arch = await listArchive(run);
        archived = arch.orders.filter((o) => !inList.has(o.orderId));
        const noDate = archived.filter((o) => !cache[o.orderId]?.orderedOn && !cache[o.orderId]?.error);
        for (let i = 0; i < noDate.length; i++) {
          const o = noDate[i];
          run.progress(`Карточки архива: ${i + 1} из ${noDate.length}`);
          try {
            cache[o.orderId] = { ...(await card(run, o.orderId)), checkedAt: Date.now(), v: CARD_V };
            read += 1;
          } catch (e) {
            if (e instanceof CardShapeError) {
              cache[o.orderId] = { ...cache[o.orderId], error: e.message, checkedAt: Date.now() };
              continue;
            }
            stopped = e instanceof CollectError ? e.message : `Ошибка: ${e?.message ?? e}`;
            break;
          }
          if (i % 5 === 4) await chrome.storage.local.set({ [key]: cache });
        }
        await chrome.storage.local.set({ [key]: cache });
        // Архив засчитан, только если прочли его весь и у всех архивных есть дата; иначе — снова в следующий прогон.
        if (arch.complete && archived.every((o) => cache[o.orderId]?.orderedOn)) {
          await chrome.storage.local.set({ archiveAt: Date.now() });
        }
      }
      const queue = list
        .map((o) => ({ o, need: cardNeed(o, cache[o.orderId], now) }))
        .filter((x) => x.need !== null)
        .sort((a, b) => a.need - b.need || String(b.o.createdAt).localeCompare(String(a.o.createdAt)));
      const portion = stopped ? [] : queue.slice(0, Math.max(0, cardsPerRun));

      for (let i = 0; i < portion.length; i++) {
        const { o } = portion[i];
        run.progress(`Карточки заказов: ${i + 1} из ${portion.length}${queue.length > portion.length ? ` (в очереди ${queue.length})` : ""}`);
        try {
          cache[o.orderId] = { ...(await card(run, o.orderId)), checkedAt: Date.now(), v: CARD_V };
          read += 1;
        } catch (e) {
          if (e instanceof CardShapeError) {
            cache[o.orderId] = { ...cache[o.orderId], error: e.message, checkedAt: Date.now() };
            continue;
          }
          // 429, нет входа, нет связи — карточки на этот раз всё, пачку отдаём со списком.
          stopped = e instanceof CollectError ? e.message : `Ошибка: ${e?.message ?? e}`;
          break;
        }
        if (i % 5 === 4) await chrome.storage.local.set({ [key]: cache });
      }
      await chrome.storage.local.set({ [key]: cache });
      await saveJournal(run, "Сверка");

      const toBatch = (o, inArchive) => ({
        orderId: o.orderId,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
        status: o.status?.value,
        statusLabel: o.status?.label,
        provider: o.provider?.value,
        providerLabel: o.provider?.label,
        trackingNumber: o.provider?.copiedTrackingNumber,
        info: o.info,
        payout: o.cost?.total,
        chatId: o.channelId,
        itemsCount: o.totalItemsCount,
        title: o.imgSet?.[0]?.alt || undefined,
        ...cardFields(cache[o.orderId]),
        ...(inArchive ? { archived: true } : {}),
      });
      const orders = [...list.map((o) => toBatch(o, false)), ...archived.map((o) => toBatch(o, true))];
      const after = Date.now();
      // Сколько карточек ещё ждут очереди (без тех, кому просто рано перечитывать номер отправления).
      const cardsLeft = list.filter((o) => cardNeed(o, cache[o.orderId], after) !== null).length;

      return {
        ok: true,
        stats: summary(run),
        cardsRead: read,
        cardsLeft,
        ...(archived.length ? { archived: archived.length } : {}),
        batch: {
          kind: "hubbro.avito-orders",
          version: 1,
          collectedAt: new Date().toISOString(),
          account: acc,
          full: complete,
          orders,
          ...(cardsLeft > 0 ? { cardsLeft } : {}),
          ...(stopped ? { stopped } : {}),
        },
      };
    } catch (e) {
      await saveJournal(run, "Сверка (ошибка)");
      return {
        ok: false,
        auth: e instanceof AuthError,
        error: e instanceof CollectError ? e.message : `Ошибка: ${e?.message ?? e}`,
        stats: summary(run),
      };
    }
  }

  const clamp = (v, [min, max], dflt) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Math.round(Number(v)))) : dflt);

  /** Настройки сверки приходят из кабинета (Настройки → Расширение Авито) и лежат в расширении. */
  function normalizeSettings(s = {}) {
    return {
      autoSync: s.autoSync === undefined ? DEFAULT_SETTINGS.autoSync : Boolean(s.autoSync),
      intervalMin: clamp(s.intervalMin, LIMITS.intervalMin, DEFAULT_SETTINGS.intervalMin),
      cardsPerRun: clamp(s.cardsPerRun, LIMITS.cardsPerRun, DEFAULT_SETTINGS.cardsPerRun),
    };
  }

  async function settings() {
    return normalizeSettings((await chrome.storage.local.get("syncSettings")).syncSettings);
  }

  async function saveSettings(patch) {
    const next = normalizeSettings({ ...(await settings()), ...patch });
    await chrome.storage.local.set({ syncSettings: next });
    return next;
  }

  /** Когда последний раз сверяли архив целиком, ISO; null — ещё не сверяли. */
  async function archiveAt() {
    const { archiveAt: at } = await chrome.storage.local.get("archiveAt");
    return at ? new Date(at).toISOString() : null;
  }

  globalThis.__hubbro = { sync, settings, saveSettings, archiveAt, DEFAULT_SETTINGS, LIMITS };
}

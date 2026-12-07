// Модель данных склада. Описание — docs/WAREHOUSE.md

/** Поставка (= партия): одна модель за один день, одна сумма на всю поставку. */
export type Batch = {
  id: string;
  name: string;
  /** Дата прихода, YYYY-MM-DD. */
  date: string;
  from: string;
  /** Сколько заплатили за всю поставку, ₽. */
  total: number;
  /** Цена за штуку = total / штук, до копеек. */
  price: number;
  /** Сколько каких размеров пришло — для истории и проверки отмены. */
  delivered: { size: string; qty: number }[];
  /** Когда внесли в систему, ISO. */
  addedAt: string;
  cancelledAt?: string;
  /** Сколько каких пачек было в поставке — для истории. Штуки из них уже лежат в delivered. */
  packs?: { name: string; count: number }[];
};

/**
 * Статусы джинсы, у которой уже есть заказ. «На складе» хранится количеством, см. SizeStock.stock.
 * `sold` — продана: на складе не показывается (правило 12), запись остаётся ради закупки заказа (аналитика).
 */
export type UnitStatus = "reserve" | "returnStock" | "sent" | "delivered" | "returnTransit" | "sold";

/** Джинса, привязанная к заказу: с этого момента она уникальная. */
export type Unit = {
  /** Номер заказа — номер сделки Авито. */
  order: string;
  /** Дата заказа, ДД.ММ. */
  orderDate: string;
  status: UnitStatus;
  batchId: string;
  pickupPoint?: string;
  /**
   * Заведена задним числом у «Завершён», которому размер выбрали уже после выкупа: полку не трогали, запись только
   * ради закупки в аналитике. Сменили размер — сверка переносит её, убрали — удаляет.
   */
  late?: true;
};

export type SizeStock = {
  size: string;
  /** Безликие джинсы на полке: сколько штук из каждой партии. */
  stock: { batchId: string; qty: number }[];
  units: Unit[];
};

/** Пороги цвета остатка: ≤ lowMax — мало, ≤ midMax — норм, больше — много. */
export type Thresholds = {
  lowMax: number;
  midMax: number;
};

export type Model = {
  id: string;
  name: string;
  /** Название категории (см. Category.name). */
  category: string;
  batches: Batch[];
  /** Порядок массива = порядок размеров на экране (можно менять в настройках). */
  sizes: SizeStock[];
  /** Свои пороги модели. Нет — берутся пороги категории. */
  thresholds?: Thresholds;
  /** Скрытые размеры: не показываются на складе и в поставке. Скрыть можно только пустой размер. */
  hiddenSizes?: string[];
  /** В архиве: не видна на складе и в поставке, в истории остаётся. */
  archived?: boolean;
  /** Код на бирке: 1–4 буквы или цифры, «КЛ». Пишется после номера заказа: N338871-КЛ. Уникален среди моделей. */
  code?: string;
  /** Пачки модели: собираются в «+ Поставке», переименовать и удалить — в настройках модели. */
  packs?: Pack[];
  /** Списания со склада, включая отменённые. Ничего не удаляется. */
  writeOffs?: WriteOff[];
};

export type WriteOffReason = "mistake" | "defect" | "lost" | "other";

/** Списание: штуки одной поставки одного размера ушли из учёта. Отмена возвращает их на полку той же поставки. */
export type WriteOff = {
  id: string;
  size: string;
  batchId: string;
  qty: number;
  reason: WriteOffReason;
  /** Текст причины; обязателен для «Другое». */
  note?: string;
  at: string;
  /** Заказы, у которых сняли резерв: на полке не хватило штук. */
  orders?: string[];
  /**
   * Брак из возврата: номер заказа. Ставит сверка, когда заказ стал «Брак». С полки не вычиталось — джинса
   * с заказом просто ушла из учёта. Не отменяется: заказ закрыт.
   */
  fromReturn?: string;
  cancelledAt?: string;
  cancelNote?: string;
};

/** Пачка: готовый набор размеров, всегда по одной штуке каждого. Нужна только для ввода поставки. */
export type Pack = {
  id: string;
  name: string;
  sizes: string[];
};

/** Пачка в карточке поставки: сколько пачек пришло. fresh — собрана в этой поставке, ещё не у модели. */
export type DeliveryPack = Pack & { count: number; fresh?: boolean };

export type Category = {
  id: string;
  name: string;
  /** Шаблон размеров: новая модель категории получает их, окно поставки их подсказывает. */
  sizes: string[];
  thresholds: Thresholds;
};

export type DisplaySettings = {
  /** Показывать на плитках размеры с нулём. */
  showZeroOnTiles: boolean;
  /** Показывать «+N» — возвраты, которые едут к нам или ждут разбора. */
  showIncoming: boolean;
  /** Сколько рядов чипов на плитке (по 3 в ряд). */
  tileRows: 2 | 3;
};

/** Запись истории об изменении настроек. */
export type SettingsLogEntry = {
  id: string;
  at: string;
  text: string;
};

/** Одна модель в окне «+ Поставка». Из каждой строки получается отдельная поставка. */
export type DeliveryLine = {
  key: string;
  /** null — новая модель, создаётся прямо из поставки. */
  modelId: string | null;
  newModel: { name: string; category: string };
  /** Сумма за всю поставку, строкой как в поле ввода: пусто — ещё не вписали. */
  total: string;
  /** На сколько штук прибавляют кнопки −/+: 1, 2, 5, 10 или своё. */
  step: number;
  sizes: string[];
  /** Отдельные штуки по размерам — сверх пачек. */
  qty: Record<string, number>;
  /** Пачки в карточке. Нет — старый черновик, пачек нет. */
  packs?: DeliveryPack[];
};

export type DeliveryInput = {
  date: string;
  /** Дату поменяли руками. Нет — черновик откроется с сегодняшней датой. */
  dateSet?: boolean;
  from: string;
  lines: DeliveryLine[];
};

export type DeliveryDraft = DeliveryInput & {
  id: string;
  updatedAt: string;
};

export type StockLevel ="zero" | "low" | "mid" | "ok";

export type SizeSummary = {
  size: string;
  qty: number;
  incoming: number;
  level: StockLevel;
};

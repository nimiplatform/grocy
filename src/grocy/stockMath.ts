import type {
  Battery,
  Chore,
  ChorePeriodType,
  DueStatus,
  GrocyState,
  Product,
  ScheduleStatus,
  ShoppingItemSource,
  ShoppingListItem,
  StockEntry,
  StockJournalEntry,
  StockOverviewRow,
  StockSummaryMetrics,
  StorageLocation,
} from './types';

export const NEVER_OVERDUE_DATE = '2999-12-31';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function getTodayIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_RE.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year
    && d.getUTCMonth() === month - 1
    && d.getUTCDate() === day
  );
}

function isoToUtcMs(iso: string): number {
  const match = ISO_DATE_RE.exec(iso.trim());
  if (!match) return Number.NaN;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function utcDateToIso(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysToIso(baseIso: string, deltaDays: number): string {
  const ms = isoToUtcMs(baseIso);
  if (!Number.isFinite(ms)) return baseIso;
  const next = new Date(ms + Math.trunc(deltaDays) * 86_400_000);
  return utcDateToIso(next);
}

export function addMonthsToIso(baseIso: string, deltaMonths: number): string {
  const match = ISO_DATE_RE.exec(baseIso.trim());
  if (!match) return baseIso;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1 + Math.trunc(deltaMonths);
  const day = Number(match[3]);
  const targetFirst = new Date(Date.UTC(year, monthIndex, 1));
  const lastDayOfTargetMonth = new Date(
    Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);
  return utcDateToIso(
    new Date(Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth(), clampedDay)),
  );
}

export function diffDaysIso(targetIso: string, referenceIso: string): number {
  const targetMs = isoToUtcMs(targetIso);
  const refMs = isoToUtcMs(referenceIso);
  if (!Number.isFinite(targetMs) || !Number.isFinite(refMs)) return 0;
  return Math.round((targetMs - refMs) / 86_400_000);
}

/**
 * Supports Grocy's authentic date shorthands (from Grocy README):
 * - `x` -> `2999-12-31` (Never overdue)
 * - `[+/-]n[d|m|y]` -> relative offset from today (e.g. `+7d`, `+1m`, `-2d`)
 * - `YYYYMMDD` -> `YYYY-MM-DD`
 * - `YYYYMMe` or `YYYYMM+` -> end of given month
 * - `MMDD` -> given month/day this year if >= today, otherwise next year
 * - `YYYY-MM-DD` -> canonical ISO date
 */
export function parseGrocyDateShorthand(
  rawInput: string,
  todayIso: string = getTodayIso(),
): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (trimmed.toLowerCase() === 'x' || trimmed.toLowerCase() === 'never') {
    return NEVER_OVERDUE_DATE;
  }

  if (isValidIsoDate(trimmed)) {
    return trimmed;
  }

  const relativeMatch = /^([+-])(\d+)([dmy])$/i.exec(trimmed);
  if (relativeMatch) {
    const sign = relativeMatch[1] === '-' ? -1 : 1;
    const value = Number.parseInt(relativeMatch[2]!, 10) * sign;
    const unit = relativeMatch[3]!.toLowerCase();
    if (unit === 'd') return addDaysToIso(todayIso, value);
    if (unit === 'm') return addMonthsToIso(todayIso, value);
    if (unit === 'y') return addMonthsToIso(todayIso, value * 12);
  }

  const yyyymmEndMatch = /^(\d{4})(\d{2})[e+]$/i.exec(trimmed);
  if (yyyymmEndMatch) {
    const year = Number(yyyymmEndMatch[1]);
    const month = Number(yyyymmEndMatch[2]);
    if (month >= 1 && month <= 12) {
      const endDate = new Date(Date.UTC(year, month, 0));
      return utcDateToIso(endDate);
    }
    return null;
  }

  const yyyymmddMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(trimmed);
  if (yyyymmddMatch) {
    const candidate = `${yyyymmddMatch[1]}-${yyyymmddMatch[2]}-${yyyymmddMatch[3]}`;
    return isValidIsoDate(candidate) ? candidate : null;
  }

  const mmddMatch = /^(\d{2})(\d{2})$/.exec(trimmed);
  if (mmddMatch && isValidIsoDate(todayIso)) {
    const currentYear = Number(todayIso.slice(0, 4));
    const thisYearCandidate = `${currentYear}-${mmddMatch[1]}-${mmddMatch[2]}`;
    if (!isValidIsoDate(thisYearCandidate)) return null;
    if (diffDaysIso(thisYearCandidate, todayIso) < 0) {
      const nextYearCandidate = `${currentYear + 1}-${mmddMatch[1]}-${mmddMatch[2]}`;
      return isValidIsoDate(nextYearCandidate) ? nextYearCandidate : null;
    }
    return thisYearCandidate;
  }

  return null;
}

export function formatRelativeDueLabel(daysUntilDue: number | null, bestBeforeDate: string | null): string {
  if (!bestBeforeDate) return '—';
  if (bestBeforeDate === NEVER_OVERDUE_DATE) return 'Never overdue';
  if (daysUntilDue === null) return bestBeforeDate;
  if (daysUntilDue === 0) return 'Due today';
  if (daysUntilDue === 1) return 'In 1 day';
  if (daysUntilDue > 1) return `In ${daysUntilDue} days`;
  if (daysUntilDue === -1) return '1 day ago';
  return `${Math.abs(daysUntilDue)} days ago`;
}

export function classifyDueStatus(
  bestBeforeDate: string | null,
  dueType: Product['dueType'],
  dueSoonDays: number,
  todayIso: string = getTodayIso(),
): DueStatus {
  if (!bestBeforeDate || bestBeforeDate === NEVER_OVERDUE_DATE) {
    return 'never';
  }
  const days = diffDaysIso(bestBeforeDate, todayIso);
  if (days < 0) {
    return dueType === 'expiration' ? 'expired' : 'overdue';
  }
  if (days <= Math.max(0, dueSoonDays)) {
    return 'due-soon';
  }
  return 'fresh';
}

export function classifyScheduleStatus(
  nextDateIso: string,
  dueSoonDays: number,
  todayIso: string = getTodayIso(),
): ScheduleStatus {
  const days = diffDaysIso(nextDateIso, todayIso);
  if (days < 0) return 'overdue';
  if (days === 0) return 'due-today';
  if (days <= Math.max(0, dueSoonDays)) return 'due-soon';
  return 'ok';
}

/**
 * Grocy's authentic consume priority (FEFO):
 * 1. Opened items first
 * 2. Earliest best-before date first
 * 3. Earliest purchased date (FIFO)
 */
export function sortStockEntriesForConsume(entries: readonly StockEntry[]): StockEntry[] {
  return [...entries].sort((a, b) => {
    if (a.opened !== b.opened) return a.opened ? -1 : 1;
    if (a.bestBeforeDate !== b.bestBeforeDate) {
      return a.bestBeforeDate.localeCompare(b.bestBeforeDate);
    }
    if (a.purchasedDate !== b.purchasedDate) {
      return a.purchasedDate.localeCompare(b.purchasedDate);
    }
    return a.id.localeCompare(b.id);
  });
}

function roundAmount(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

export function createId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}

export function computeStockOverview(
  state: GrocyState,
  todayIso: string = getTodayIso(),
): StockOverviewRow[] {
  const groupById = new Map(state.productGroups.map((g) => [g.id, g.name]));
  const locationById = new Map(state.locations.map((l) => [l.id, l.name]));

  const entriesByProduct = new Map<string, StockEntry[]>();
  for (const entry of state.stockEntries) {
    if (entry.amount <= 0) continue;
    const list = entriesByProduct.get(entry.productId) ?? [];
    list.push(entry);
    entriesByProduct.set(entry.productId, list);
  }

  return state.products
    .map<StockOverviewRow>((product) => {
      const entries = sortStockEntriesForConsume(entriesByProduct.get(product.id) ?? []);
      let totalAmount = 0;
      let openedAmount = 0;
      let estimatedValue = 0;
      let nextDueDate: string | null = null;
      let lastPurchasedDate: string | null = null;
      const locSet = new Set<string>();

      for (const entry of entries) {
        totalAmount = roundAmount(totalAmount + entry.amount);
        if (entry.opened) {
          openedAmount = roundAmount(openedAmount + entry.amount);
        }
        const unitPrice = entry.price > 0 ? entry.price : product.lastUnitPrice;
        estimatedValue = roundCurrency(estimatedValue + entry.amount * unitPrice);

        const locName = locationById.get(entry.locationId);
        if (locName) locSet.add(locName);

        if (nextDueDate === null || entry.bestBeforeDate.localeCompare(nextDueDate) < 0) {
          nextDueDate = entry.bestBeforeDate;
        }
        if (lastPurchasedDate === null || entry.purchasedDate.localeCompare(lastPurchasedDate) > 0) {
          lastPurchasedDate = entry.purchasedDate;
        }
      }

      const unopenedAmount = roundAmount(Math.max(0, totalAmount - openedAmount));
      const effectiveAmount = product.treatOpenedAsOutOfStock ? unopenedAmount : totalAmount;
      const missingAmount = roundAmount(Math.max(0, product.minStockAmount - effectiveAmount));
      const isBelowMinStock = product.minStockAmount > 0 && effectiveAmount < product.minStockAmount;

      const daysUntilDue =
        nextDueDate && nextDueDate !== NEVER_OVERDUE_DATE
          ? diffDaysIso(nextDueDate, todayIso)
          : null;

      const dueStatus =
        entries.length === 0
          ? 'never'
          : classifyDueStatus(nextDueDate, product.dueType, state.settings.dueSoonDays, todayIso);

      return {
        product,
        groupName: groupById.get(product.productGroupId) ?? 'Uncategorized',
        defaultLocationName: locationById.get(product.defaultLocationId) ?? 'Pantry',
        locationsInStock: locSet.size > 0 ? [...locSet] : [locationById.get(product.defaultLocationId) ?? 'Pantry'],
        entries,
        totalAmount,
        openedAmount,
        unopenedAmount,
        effectiveAmount,
        nextDueDate,
        daysUntilDue,
        dueStatus,
        isBelowMinStock,
        missingAmount,
        estimatedValue,
        lastPurchasedDate,
      };
    })
    .sort((a, b) => {
      const rank = (status: DueStatus): number => {
        if (status === 'expired') return 0;
        if (status === 'overdue') return 1;
        if (status === 'due-soon') return 2;
        if (status === 'fresh') return 3;
        return 4;
      };
      const rDiff = rank(a.dueStatus) - rank(b.dueStatus);
      if (rDiff !== 0) return rDiff;
      if (a.nextDueDate && b.nextDueDate && a.nextDueDate !== b.nextDueDate) {
        return a.nextDueDate.localeCompare(b.nextDueDate);
      }
      return a.product.name.localeCompare(b.product.name);
    });
}

export function computeStockSummary(rows: readonly StockOverviewRow[]): StockSummaryMetrics {
  let inStockProductCount = 0;
  let totalEntries = 0;
  let expiredCount = 0;
  let overdueCount = 0;
  let dueSoonCount = 0;
  let belowMinStockCount = 0;
  let totalValue = 0;

  for (const row of rows) {
    if (row.totalAmount > 0) {
      inStockProductCount += 1;
    }
    totalEntries += row.entries.length;
    totalValue = roundCurrency(totalValue + row.estimatedValue);
    if (row.dueStatus === 'expired') expiredCount += 1;
    else if (row.dueStatus === 'overdue') overdueCount += 1;
    else if (row.dueStatus === 'due-soon') dueSoonCount += 1;
    if (row.isBelowMinStock) belowMinStockCount += 1;
  }

  return {
    inStockProductCount,
    totalEntries,
    expiredCount,
    overdueCount,
    dueSoonCount,
    belowMinStockCount,
    totalValue,
  };
}

function appendJournal(
  journal: readonly StockJournalEntry[],
  entry: StockJournalEntry,
): StockJournalEntry[] {
  return [entry, ...journal].slice(0, 200);
}

export function syncBelowMinStockToShoppingList(
  state: GrocyState,
  todayIso: string = getTodayIso(),
  targetListId?: string,
): { readonly state: GrocyState; readonly addedCount: number; readonly updatedCount: number } {
  const listId = targetListId ?? state.shoppingLists[0]?.id ?? 'list-weekly';
  const rows = computeStockOverview(state, todayIso);
  let nextItems = [...state.shoppingListItems];
  let addedCount = 0;
  let updatedCount = 0;
  const nowIso = new Date().toISOString();

  for (const row of rows) {
    if (!row.isBelowMinStock || row.missingAmount <= 0) continue;
    const needed = Math.ceil(row.missingAmount * 100) / 100;
    const existingIdx = nextItems.findIndex(
      (item) => item.listId === listId && !item.done && item.productId === row.product.id,
    );
    if (existingIdx >= 0) {
      const existing = nextItems[existingIdx]!;
      if (existing.amount < needed) {
        nextItems[existingIdx] = {
          ...existing,
          amount: needed,
          note: existing.note || `Restock to min. ${row.product.minStockAmount} ${row.product.unit}`,
        };
        updatedCount += 1;
      }
    } else {
      nextItems = [
        ...nextItems,
        {
          id: createId('shop'),
          listId,
          productId: row.product.id,
          name: row.product.name,
          amount: needed,
          unit: row.product.unit,
          note: `Below min. stock (${row.effectiveAmount}/${row.product.minStockAmount})`,
          done: false,
          source: 'auto-min-stock',
          addedAt: nowIso,
        },
      ];
      addedCount += 1;
    }
  }

  if (addedCount === 0 && updatedCount === 0) {
    return { state, addedCount: 0, updatedCount: 0 };
  }

  return {
    state: {
      ...state,
      shoppingListItems: nextItems,
    },
    addedCount,
    updatedCount,
  };
}

export function addOverdueExpiredToShoppingList(
  state: GrocyState,
  todayIso: string = getTodayIso(),
  targetListId?: string,
): { readonly state: GrocyState; readonly addedCount: number } {
  const listId = targetListId ?? state.shoppingLists[0]?.id ?? 'list-weekly';
  const rows = computeStockOverview(state, todayIso);
  let nextItems = [...state.shoppingListItems];
  let addedCount = 0;
  const nowIso = new Date().toISOString();

  for (const row of rows) {
    if (row.dueStatus !== 'expired' && row.dueStatus !== 'overdue') continue;
    const existing = nextItems.find(
      (item) => item.listId === listId && !item.done && item.productId === row.product.id,
    );
    if (existing) continue;
    nextItems = [
      ...nextItems,
      {
        id: createId('shop'),
        listId,
        productId: row.product.id,
        name: row.product.name,
        amount: Math.max(1, row.totalAmount || 1),
        unit: row.product.unit,
        note: row.dueStatus === 'expired' ? 'Replace expired stock' : 'Replace overdue stock',
        done: false,
        source: 'overdue-restock',
        addedAt: nowIso,
      },
    ];
    addedCount += 1;
  }

  return {
    state: addedCount > 0 ? { ...state, shoppingListItems: nextItems } : state,
    addedCount,
  };
}

export interface PurchaseStockInput {
  readonly productId: string;
  readonly amount: number;
  readonly bestBeforeDate?: string;
  readonly purchasedDate?: string;
  readonly locationId?: string;
  readonly price?: number; // unit price
  readonly store?: string;
  readonly note?: string;
}

export function purchaseStock(
  state: GrocyState,
  input: PurchaseStockInput,
  todayIso: string = getTodayIso(),
): GrocyState {
  const product = state.products.find((p) => p.id === input.productId);
  if (!product) return state;

  const amount = roundAmount(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) return state;

  const purchasedDate = input.purchasedDate && isValidIsoDate(input.purchasedDate)
    ? input.purchasedDate
    : todayIso;

  const resolvedDue = input.bestBeforeDate
    ? parseGrocyDateShorthand(input.bestBeforeDate, todayIso)
    : null;
  const bestBeforeDate =
    resolvedDue
    ?? (product.defaultBestBeforeDays < 0
      ? NEVER_OVERDUE_DATE
      : addDaysToIso(purchasedDate, Math.max(1, product.defaultBestBeforeDays)));

  const locationId = input.locationId || product.defaultLocationId;
  const price =
    typeof input.price === 'number' && Number.isFinite(input.price) && input.price >= 0
      ? roundCurrency(input.price)
      : product.lastUnitPrice;

  const newEntry: StockEntry = {
    id: createId('entry'),
    productId: product.id,
    locationId,
    amount,
    bestBeforeDate,
    purchasedDate,
    price,
    store: (input.store ?? '').trim(),
    opened: false,
    openedDate: null,
    note: (input.note ?? '').trim(),
  };

  const nextProducts =
    price > 0 && price !== product.lastUnitPrice
      ? state.products.map((p) => (p.id === product.id ? { ...p, lastUnitPrice: price } : p))
      : state.products;

  const journalEntry: StockJournalEntry = {
    id: createId('jrn'),
    timestamp: new Date().toISOString(),
    productId: product.id,
    productName: product.name,
    transactionType: 'purchase',
    amount,
    unit: product.unit,
    locationId,
    note: [
      input.store?.trim() ? `Store: ${input.store.trim()}` : '',
      `Due ${bestBeforeDate}`,
      input.note?.trim() ?? '',
    ]
      .filter(Boolean)
      .join(' · '),
  };

  return {
    ...state,
    products: nextProducts,
    stockEntries: [...state.stockEntries, newEntry],
    stockJournal: appendJournal(state.stockJournal, journalEntry),
  };
}

export interface ConsumeStockInput {
  readonly productId: string;
  readonly amount: number;
  readonly locationId?: string;
  readonly spoiled?: boolean;
  readonly note?: string;
}

export function consumeStock(
  state: GrocyState,
  input: ConsumeStockInput,
  todayIso: string = getTodayIso(),
): GrocyState {
  const product = state.products.find((p) => p.id === input.productId);
  if (!product) return state;

  let remaining = roundAmount(input.amount);
  if (!Number.isFinite(remaining) || remaining <= 0) return state;

  const candidateIds = new Set(
    sortStockEntriesForConsume(
      state.stockEntries.filter(
        (e) => e.productId === product.id && (!input.locationId || e.locationId === input.locationId),
      ),
    ).map((e) => e.id),
  );
  if (candidateIds.size === 0) return state;

  const orderedCandidates = sortStockEntriesForConsume(
    state.stockEntries.filter((e) => candidateIds.has(e.id)),
  );
  const reductions = new Map<string, number>();
  let totalConsumed = 0;
  let lastLocationId = input.locationId || product.defaultLocationId;

  for (const entry of orderedCandidates) {
    if (remaining <= 0) break;
    const take = roundAmount(Math.min(entry.amount, remaining));
    if (take <= 0) continue;
    reductions.set(entry.id, take);
    remaining = roundAmount(remaining - take);
    totalConsumed = roundAmount(totalConsumed + take);
    lastLocationId = entry.locationId;
  }

  if (totalConsumed <= 0) return state;

  const nextEntries: StockEntry[] = [];
  for (const entry of state.stockEntries) {
    const taken = reductions.get(entry.id);
    if (!taken) {
      nextEntries.push(entry);
      continue;
    }
    const left = roundAmount(entry.amount - taken);
    if (left > 0.0001) {
      nextEntries.push({ ...entry, amount: left });
    }
  }

  const journalEntry: StockJournalEntry = {
    id: createId('jrn'),
    timestamp: new Date().toISOString(),
    productId: product.id,
    productName: product.name,
    transactionType: input.spoiled ? 'spoil' : 'consume',
    amount: totalConsumed,
    unit: product.unit,
    locationId: lastLocationId,
    note: (input.note ?? (input.spoiled ? 'Marked as spoiled' : 'Consumed (FEFO)')).trim(),
  };

  const updated: GrocyState = {
    ...state,
    stockEntries: nextEntries,
    stockJournal: appendJournal(state.stockJournal, journalEntry),
  };

  if (updated.settings.autoAddBelowMinStock) {
    return syncBelowMinStockToShoppingList(updated, todayIso).state;
  }

  return updated;
}

export interface OpenStockInput {
  readonly productId: string;
  readonly amount?: number;
  readonly locationId?: string;
}

export function openStock(
  state: GrocyState,
  input: OpenStockInput,
  todayIso: string = getTodayIso(),
): GrocyState {
  const product = state.products.find((p) => p.id === input.productId);
  if (!product) return state;

  let remaining = roundAmount(input.amount ?? 1);
  if (!Number.isFinite(remaining) || remaining <= 0) return state;

  const unopened = sortStockEntriesForConsume(
    state.stockEntries.filter(
      (e) =>
        e.productId === product.id
        && !e.opened
        && (!input.locationId || e.locationId === input.locationId),
    ),
  );
  if (unopened.length === 0) return state;

  const toOpen = new Map<string, number>();
  let totalOpened = 0;
  let lastLocationId = input.locationId || product.defaultLocationId;

  for (const entry of unopened) {
    if (remaining <= 0) break;
    const take = roundAmount(Math.min(entry.amount, remaining));
    if (take <= 0) continue;
    toOpen.set(entry.id, take);
    remaining = roundAmount(remaining - take);
    totalOpened = roundAmount(totalOpened + take);
    lastLocationId = entry.locationId;
  }

  if (totalOpened <= 0) return state;

  const nextEntries: StockEntry[] = [];
  for (const entry of state.stockEntries) {
    const openAmt = toOpen.get(entry.id);
    if (!openAmt) {
      nextEntries.push(entry);
      continue;
    }
    const leftUnopened = roundAmount(entry.amount - openAmt);
    if (leftUnopened <= 0.0001) {
      nextEntries.push({
        ...entry,
        opened: true,
        openedDate: todayIso,
      });
    } else {
      nextEntries.push({ ...entry, amount: leftUnopened });
      nextEntries.push({
        ...entry,
        id: createId('entry'),
        amount: openAmt,
        opened: true,
        openedDate: todayIso,
      });
    }
  }

  const journalEntry: StockJournalEntry = {
    id: createId('jrn'),
    timestamp: new Date().toISOString(),
    productId: product.id,
    productName: product.name,
    transactionType: 'open',
    amount: totalOpened,
    unit: product.unit,
    locationId: lastLocationId,
    note: 'Marked as opened',
  };

  const updated: GrocyState = {
    ...state,
    stockEntries: nextEntries,
    stockJournal: appendJournal(state.stockJournal, journalEntry),
  };

  if (updated.settings.autoAddBelowMinStock && product.treatOpenedAsOutOfStock) {
    return syncBelowMinStockToShoppingList(updated, todayIso).state;
  }

  return updated;
}

export interface TransferStockInput {
  readonly productId: string;
  readonly fromLocationId: string;
  readonly toLocationId: string;
  readonly amount: number;
  readonly note?: string;
}

export function transferStock(
  state: GrocyState,
  input: TransferStockInput,
  _todayIso: string = getTodayIso(),
): GrocyState {
  if (input.fromLocationId === input.toLocationId) return state;
  const product = state.products.find((p) => p.id === input.productId);
  if (!product) return state;

  let remaining = roundAmount(input.amount);
  if (!Number.isFinite(remaining) || remaining <= 0) return state;

  const candidates = sortStockEntriesForConsume(
    state.stockEntries.filter(
      (e) => e.productId === product.id && e.locationId === input.fromLocationId,
    ),
  );
  if (candidates.length === 0) return state;

  const moves = new Map<string, number>();
  let totalMoved = 0;

  for (const entry of candidates) {
    if (remaining <= 0) break;
    const take = roundAmount(Math.min(entry.amount, remaining));
    if (take <= 0) continue;
    moves.set(entry.id, take);
    remaining = roundAmount(remaining - take);
    totalMoved = roundAmount(totalMoved + take);
  }

  if (totalMoved <= 0) return state;

  const nextEntries: StockEntry[] = [];
  for (const entry of state.stockEntries) {
    const moved = moves.get(entry.id);
    if (!moved) {
      nextEntries.push(entry);
      continue;
    }
    const left = roundAmount(entry.amount - moved);
    if (left <= 0.0001) {
      nextEntries.push({
        ...entry,
        locationId: input.toLocationId,
      });
    } else {
      nextEntries.push({ ...entry, amount: left });
      nextEntries.push({
        ...entry,
        id: createId('entry'),
        amount: moved,
        locationId: input.toLocationId,
      });
    }
  }

  const fromName = state.locations.find((l) => l.id === input.fromLocationId)?.name ?? input.fromLocationId;
  const toName = state.locations.find((l) => l.id === input.toLocationId)?.name ?? input.toLocationId;

  const journalEntry: StockJournalEntry = {
    id: createId('jrn'),
    timestamp: new Date().toISOString(),
    productId: product.id,
    productName: product.name,
    transactionType: 'transfer',
    amount: totalMoved,
    unit: product.unit,
    locationId: input.fromLocationId,
    toLocationId: input.toLocationId,
    note: (input.note?.trim() || `${fromName} → ${toName}`),
  };

  return {
    ...state,
    stockEntries: nextEntries,
    stockJournal: appendJournal(state.stockJournal, journalEntry),
  };
}

export interface AddShoppingItemInput {
  readonly listId?: string;
  readonly listName?: string;
  readonly productId?: string | null;
  readonly name: string;
  readonly amount?: number;
  readonly unit?: string;
  readonly note?: string;
  readonly source?: ShoppingItemSource;
}

export function addShoppingListItem(
  state: GrocyState,
  input: AddShoppingItemInput,
): { readonly state: GrocyState; readonly item: ShoppingListItem; readonly merged: boolean } {
  const cleanedName = input.name.trim();
  const targetList =
    (input.listId ? state.shoppingLists.find((l) => l.id === input.listId) : undefined)
    ?? (input.listName
      ? state.shoppingLists.find((l) => l.name.toLowerCase() === input.listName!.trim().toLowerCase())
      : undefined)
    ?? state.shoppingLists[0]
    ?? { id: 'list-weekly', name: 'Weekly Groceries' };

  const matchedProduct =
    (input.productId ? state.products.find((p) => p.id === input.productId) : undefined)
    ?? state.products.find((p) => p.name.toLowerCase() === cleanedName.toLowerCase())
    ?? null;

  const amount =
    typeof input.amount === 'number' && Number.isFinite(input.amount) && input.amount > 0
      ? roundAmount(input.amount)
      : 1;
  const unit = (input.unit?.trim() || matchedProduct?.unit || 'Piece').slice(0, 40);
  const note = (input.note ?? '').trim().slice(0, 500);
  const displayName = cleanedName || matchedProduct?.name || 'Grocery Item';
  const source: ShoppingItemSource = input.source ?? 'manual';

  const existingIdx = state.shoppingListItems.findIndex(
    (item) =>
      item.listId === targetList.id
      && !item.done
      && (
        (matchedProduct && item.productId === matchedProduct.id)
        || item.name.toLowerCase() === displayName.toLowerCase()
      ),
  );

  if (existingIdx >= 0) {
    const existing = state.shoppingListItems[existingIdx]!;
    const mergedNote = note && !existing.note.includes(note)
      ? [existing.note, note].filter(Boolean).join(' · ')
      : existing.note;
    const mergedItem: ShoppingListItem = {
      ...existing,
      amount: roundAmount(existing.amount + amount),
      unit: existing.unit || unit,
      note: mergedNote,
    };
    const nextItems = state.shoppingListItems.map((item, idx) =>
      idx === existingIdx ? mergedItem : item,
    );
    return {
      state: { ...state, shoppingListItems: nextItems },
      item: mergedItem,
      merged: true,
    };
  }

  const newItem: ShoppingListItem = {
    id: createId('shop'),
    listId: targetList.id,
    productId: matchedProduct?.id ?? null,
    name: displayName,
    amount,
    unit,
    note,
    done: false,
    source,
    addedAt: new Date().toISOString(),
  };

  return {
    state: {
      ...state,
      shoppingListItems: [...state.shoppingListItems, newItem],
    },
    item: newItem,
    merged: false,
  };
}

export function purchaseCheckedShoppingItems(
  state: GrocyState,
  listId: string,
  todayIso: string = getTodayIso(),
): { readonly state: GrocyState; readonly purchasedCount: number } {
  const checked = state.shoppingListItems.filter((item) => item.listId === listId && item.done);
  if (checked.length === 0) return { state, purchasedCount: 0 };

  let current = state;
  const defaultLocationId = current.locations[0]?.id ?? 'loc-pantry';
  const defaultGroupId = current.productGroups[0]?.id ?? 'grp-pantry';

  for (const item of checked) {
    let productId = item.productId;
    if (!productId || !current.products.some((p) => p.id === productId)) {
      const existing = current.products.find(
        (p) => p.name.toLowerCase() === item.name.toLowerCase(),
      );
      if (existing) {
        productId = existing.id;
      } else {
        const created: Product = {
          id: createId('prod'),
          name: item.name,
          description: '',
          productGroupId: defaultGroupId,
          defaultLocationId,
          unit: item.unit || 'Piece',
          minStockAmount: 0,
          defaultBestBeforeDays: 14,
          dueType: 'best_before',
          caloriesPerUnit: 0,
          lastUnitPrice: 0,
          barcode: '',
          treatOpenedAsOutOfStock: false,
        };
        current = {
          ...current,
          products: [...current.products, created],
        };
        productId = created.id;
      }
    }

    current = purchaseStock(
      current,
      {
        productId,
        amount: item.amount,
        note: item.note || 'Purchased from Shopping List',
      },
      todayIso,
    );
  }

  const checkedIds = new Set(checked.map((item) => item.id));
  return {
    state: {
      ...current,
      shoppingListItems: current.shoppingListItems.filter((item) => !checkedIds.has(item.id)),
    },
    purchasedCount: checked.length,
  };
}

export function computeNextChoreDate(
  periodType: ChorePeriodType,
  periodDays: number,
  fromIso: string,
): string {
  if (periodType === 'daily') return addDaysToIso(fromIso, 1);
  if (periodType === 'weekly') return addDaysToIso(fromIso, 7);
  if (periodType === 'monthly') return addMonthsToIso(fromIso, 1);
  return addDaysToIso(fromIso, Math.max(1, Math.trunc(periodDays || 7)));
}

export function trackChoreExecution(
  state: GrocyState,
  choreId: string,
  todayIso: string = getTodayIso(),
): GrocyState {
  return {
    ...state,
    chores: state.chores.map((chore) => {
      if (chore.id !== choreId) return chore;
      return {
        ...chore,
        lastTrackedAt: todayIso,
        nextEstimatedExecution: computeNextChoreDate(chore.periodType, chore.periodDays, todayIso),
      };
    }),
  };
}

export function trackBatteryCharge(
  state: GrocyState,
  batteryId: string,
  todayIso: string = getTodayIso(),
): GrocyState {
  return {
    ...state,
    batteries: state.batteries.map((battery) => {
      if (battery.id !== batteryId) return battery;
      return {
        ...battery,
        lastChargedAt: todayIso,
        nextPlannedCharge: addDaysToIso(todayIso, Math.max(1, battery.chargeIntervalDays)),
      };
    }),
  };
}

export function upsertProduct(state: GrocyState, product: Product): GrocyState {
  const exists = state.products.some((p) => p.id === product.id);
  const nextProducts = exists
    ? state.products.map((p) => (p.id === product.id ? product : p))
    : [...state.products, product];
  return { ...state, products: nextProducts };
}

export function deleteProduct(state: GrocyState, productId: string): GrocyState {
  return {
    ...state,
    products: state.products.filter((p) => p.id !== productId),
    stockEntries: state.stockEntries.filter((e) => e.productId !== productId),
    shoppingListItems: state.shoppingListItems.filter((item) => item.productId !== productId),
  };
}

export function addLocation(state: GrocyState, location: StorageLocation): GrocyState {
  return {
    ...state,
    locations: [...state.locations, location],
  };
}

export function addChore(state: GrocyState, chore: Chore): GrocyState {
  return {
    ...state,
    chores: [...state.chores, chore],
  };
}

export function addBattery(state: GrocyState, battery: Battery): GrocyState {
  return {
    ...state,
    batteries: [...state.batteries, battery],
  };
}

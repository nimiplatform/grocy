import {
  getNimiShell,
  waitForNimiShell,
  type NimiAppScope,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import {
  addShoppingListItem,
  computeStockOverview,
  computeStockSummary,
  getTodayIso,
} from '../grocy/stockMath';
import { loadGrocyState, saveGrocyState } from '../grocy/storage';
import type { DueStatus, GrocyState, ShoppingItemSource } from '../grocy/types';

export const GROCY_PANTRY_INTEGRATION_ID = 'io.github.nimiplatform.grocy.pantry.v1';
export const GROCY_PANTRY_DISPLAY_NAME = 'Grocy · Household Pantry & Stock';
export const GROCY_LIST_EXPIRING_STOCK_OP = 'pantry.list_expiring_stock';
export const GROCY_ADD_SHOPPING_ITEM_OP = 'pantry.add_shopping_item';

export interface ListExpiringStockInput {
  readonly withinDays?: number;
  readonly locationName?: string;
  readonly includeExpired?: boolean;
}

export interface ExportedStockItem {
  readonly productId: string;
  readonly productName: string;
  readonly groupName: string;
  readonly locations: readonly string[];
  readonly amount: number;
  readonly openedAmount: number;
  readonly unit: string;
  readonly bestBeforeDate: string | null;
  readonly daysUntilDue: number | null;
  readonly status: DueStatus;
  readonly isBelowMinStock: boolean;
}

export interface ListExpiringStockOutput {
  readonly asOfDate: string;
  readonly withinDays: number;
  readonly expiringItems: readonly ExportedStockItem[];
  readonly activeStockSummary: {
    readonly totalProductsInStock: number;
    readonly totalStockEntries: number;
    readonly expiredCount: number;
    readonly overdueCount: number;
    readonly dueSoonCount: number;
    readonly belowMinStockCount: number;
    readonly activeItems: readonly ExportedStockItem[];
  };
}

export interface AddShoppingItemOpInput {
  readonly name: string;
  readonly amount?: number;
  readonly unit?: string;
  readonly note?: string;
  readonly listName?: string;
}

export interface AddShoppingItemOpOutput {
  readonly added: boolean;
  readonly merged: boolean;
  readonly item: {
    readonly id: string;
    readonly listId: string;
    readonly listName: string;
    readonly productId: string | null;
    readonly name: string;
    readonly amount: number;
    readonly unit: string;
    readonly note: string;
    readonly done: boolean;
    readonly source: ShoppingItemSource;
  };
  readonly shoppingListCount: number;
}

const LIST_EXPIRING_STOCK_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    withinDays: { type: 'integer', minimum: 0, maximum: 365 },
    locationName: { type: 'string', maxLength: 64 },
    includeExpired: { type: 'boolean' },
  },
});

const EXPORTED_STOCK_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    productId: { type: 'string' },
    productName: { type: 'string' },
    groupName: { type: 'string' },
    locations: { type: 'array', items: { type: 'string' } },
    amount: { type: 'number' },
    openedAmount: { type: 'number' },
    unit: { type: 'string' },
    bestBeforeDate: { type: ['string', 'null'] },
    daysUntilDue: { type: ['integer', 'null'] },
    status: { type: 'string' },
    isBelowMinStock: { type: 'boolean' },
  },
  required: [
    'productId',
    'productName',
    'groupName',
    'locations',
    'amount',
    'openedAmount',
    'unit',
    'bestBeforeDate',
    'daysUntilDue',
    'status',
    'isBelowMinStock',
  ],
};

const LIST_EXPIRING_STOCK_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    asOfDate: { type: 'string' },
    withinDays: { type: 'integer' },
    expiringItems: { type: 'array', items: EXPORTED_STOCK_ITEM_SCHEMA },
    activeStockSummary: {
      type: 'object',
      properties: {
        totalProductsInStock: { type: 'integer' },
        totalStockEntries: { type: 'integer' },
        expiredCount: { type: 'integer' },
        overdueCount: { type: 'integer' },
        dueSoonCount: { type: 'integer' },
        belowMinStockCount: { type: 'integer' },
        activeItems: { type: 'array', items: EXPORTED_STOCK_ITEM_SCHEMA },
      },
      required: [
        'totalProductsInStock',
        'totalStockEntries',
        'expiredCount',
        'overdueCount',
        'dueSoonCount',
        'belowMinStockCount',
        'activeItems',
      ],
    },
  },
  required: ['asOfDate', 'withinDays', 'expiringItems', 'activeStockSummary'],
});

const ADD_SHOPPING_ITEM_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 200 },
    amount: { type: 'number', exclusiveMinimum: 0, maximum: 10000 },
    unit: { type: 'string', maxLength: 40 },
    note: { type: 'string', maxLength: 500 },
    listName: { type: 'string', maxLength: 80 },
  },
  required: ['name'],
});

const ADD_SHOPPING_ITEM_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    added: { type: 'boolean' },
    merged: { type: 'boolean' },
    item: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        listId: { type: 'string' },
        listName: { type: 'string' },
        productId: { type: ['string', 'null'] },
        name: { type: 'string' },
        amount: { type: 'number' },
        unit: { type: 'string' },
        note: { type: 'string' },
        done: { type: 'boolean' },
        source: { type: 'string' },
      },
      required: [
        'id',
        'listId',
        'listName',
        'productId',
        'name',
        'amount',
        'unit',
        'note',
        'done',
        'source',
      ],
    },
    shoppingListCount: { type: 'integer' },
  },
  required: ['added', 'merged', 'item', 'shoppingListCount'],
});

export const GROCY_PANTRY_OPERATIONS: readonly NimiIntegrationProviderOperation[] = Object.freeze([
  {
    name: GROCY_LIST_EXPIRING_STOCK_OP,
    displayName: 'List expiring & active household stock',
    description:
      'Read Grocy household pantry items expiring within N days along with the full active stock summary across Fridge, Pantry, and Freezer.',
    inputSchemaJson: LIST_EXPIRING_STOCK_INPUT_SCHEMA,
    outputSchemaJson: LIST_EXPIRING_STOCK_OUTPUT_SCHEMA,
    effect: 'read',
    supportsCancel: false,
    retryPolicy: 'none',
  },
  {
    name: GROCY_ADD_SHOPPING_ITEM_OP,
    displayName: 'Add item to Grocy Shopping List',
    description:
      'Add an ingredient or household item (with amount, unit, and optional note) directly onto the user’s live Grocy Shopping List.',
    inputSchemaJson: ADD_SHOPPING_ITEM_INPUT_SCHEMA,
    outputSchemaJson: ADD_SHOPPING_ITEM_OUTPUT_SCHEMA,
    effect: 'write',
    supportsCancel: false,
    retryPolicy: 'none',
  },
]);

export function selectExpiringStockSnapshot(
  state: GrocyState,
  input: ListExpiringStockInput = {},
  todayIso: string = getTodayIso(),
): ListExpiringStockOutput {
  const rawWithinDays =
    typeof input.withinDays === 'number' && Number.isFinite(input.withinDays)
      ? Math.trunc(input.withinDays)
      : state.settings.dueSoonDays;
  const withinDays = Math.max(0, Math.min(365, rawWithinDays));
  const includeExpired = input.includeExpired !== false;
  const locationNeedle = input.locationName?.trim().toLowerCase() ?? '';

  const allRows = computeStockOverview(state, todayIso);
  const summary = computeStockSummary(allRows);

  const toExported = (row: (typeof allRows)[number]): ExportedStockItem => ({
    productId: row.product.id,
    productName: row.product.name,
    groupName: row.groupName,
    locations: [...row.locationsInStock],
    amount: row.totalAmount,
    openedAmount: row.openedAmount,
    unit: row.product.unit,
    bestBeforeDate: row.nextDueDate,
    daysUntilDue: row.daysUntilDue,
    status: row.dueStatus,
    isBelowMinStock: row.isBelowMinStock,
  });

  const activeRows = allRows.filter((row) => {
    if (row.totalAmount <= 0) return false;
    if (locationNeedle) {
      return row.locationsInStock.some((loc) => loc.toLowerCase() === locationNeedle);
    }
    return true;
  });

  const expiringItems = activeRows
    .filter((row) => {
      if (row.daysUntilDue === null) return false;
      if (row.daysUntilDue < 0) return includeExpired;
      return row.daysUntilDue <= withinDays;
    })
    .map(toExported);

  return {
    asOfDate: todayIso,
    withinDays,
    expiringItems,
    activeStockSummary: {
      totalProductsInStock: summary.inStockProductCount,
      totalStockEntries: summary.totalEntries,
      expiredCount: summary.expiredCount,
      overdueCount: summary.overdueCount,
      dueSoonCount: summary.dueSoonCount,
      belowMinStockCount: summary.belowMinStockCount,
      activeItems: activeRows.map(toExported),
    },
  };
}

export function executeAddShoppingItemOperation(
  readState: () => GrocyState,
  writeState: (next: GrocyState) => void,
  input: AddShoppingItemOpInput,
): AddShoppingItemOpOutput {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) {
    throw new Error('GROCY_INVALID_INPUT');
  }
  if (
    input.amount !== undefined
    && (typeof input.amount !== 'number' || !Number.isFinite(input.amount) || input.amount <= 0)
  ) {
    throw new Error('GROCY_INVALID_INPUT');
  }

  const current = readState();
  const result = addShoppingListItem(current, {
    name,
    amount: input.amount ?? 1,
    unit: typeof input.unit === 'string' ? input.unit : undefined,
    note: typeof input.note === 'string' ? input.note : undefined,
    listName: typeof input.listName === 'string' ? input.listName : undefined,
    source: 'integration',
  });

  writeState(result.state);

  const listName =
    result.state.shoppingLists.find((l) => l.id === result.item.listId)?.name ?? 'Weekly Groceries';
  const shoppingListCount = result.state.shoppingListItems.filter(
    (item) => item.listId === result.item.listId && !item.done,
  ).length;

  return {
    added: true,
    merged: result.merged,
    item: {
      id: result.item.id,
      listId: result.item.listId,
      listName,
      productId: result.item.productId,
      name: result.item.name,
      amount: result.item.amount,
      unit: result.item.unit,
      note: result.item.note,
      done: result.item.done,
      source: result.item.source,
    },
    shoppingListCount,
  };
}

export function dispatchGrocyPantryOperation(
  readState: () => GrocyState,
  writeState: (next: GrocyState) => void,
  operation: string,
  inputJson: string,
  todayIso: string = getTodayIso(),
): unknown {
  const parsed = inputJson ? (JSON.parse(inputJson) as unknown) : {};
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('GROCY_INVALID_INPUT');
  }
  const obj = parsed as Record<string, unknown>;

  if (operation === GROCY_LIST_EXPIRING_STOCK_OP) {
    return selectExpiringStockSnapshot(
      readState(),
      {
        withinDays: typeof obj.withinDays === 'number' ? obj.withinDays : undefined,
        locationName: typeof obj.locationName === 'string' ? obj.locationName : undefined,
        includeExpired: typeof obj.includeExpired === 'boolean' ? obj.includeExpired : undefined,
      },
      todayIso,
    );
  }

  if (operation === GROCY_ADD_SHOPPING_ITEM_OP) {
    return executeAddShoppingItemOperation(readState, writeState, {
      name: typeof obj.name === 'string' ? obj.name : '',
      amount: typeof obj.amount === 'number' ? obj.amount : undefined,
      unit: typeof obj.unit === 'string' ? obj.unit : undefined,
      note: typeof obj.note === 'string' ? obj.note : undefined,
      listName: typeof obj.listName === 'string' ? obj.listName : undefined,
    });
  }

  throw new Error('GROCY_UNSUPPORTED_OPERATION');
}

export async function serveGrocyPantryScope(
  provider: NimiAppIntegrationProvider,
  readState: () => GrocyState,
  writeState: (next: GrocyState) => void,
  signal: AbortSignal,
  options: { readonly todayIso?: () => string } = {},
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: GROCY_PANTRY_INTEGRATION_ID,
    displayName: GROCY_PANTRY_DISPLAY_NAME,
    skill:
      'Inspect expiring and active household pantry stock in Grocy and add missing groceries directly onto Grocy’s live Shopping List.',
    operations: [...GROCY_PANTRY_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('GROCY_TARGET_MISMATCH');
          }
          const payload = dispatchGrocyPantryOperation(
            readState,
            writeState,
            call.operation,
            call.inputJson,
            options.todayIso?.() ?? getTodayIso(),
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^GROCY_[A-Z_]+$/.test(cause.message)
              ? cause.message
              : 'GROCY_OPERATION_FAILED';
        }
        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Passively attaches to `<nimi-shell>` and registers `io.github.nimiplatform.grocy.pantry.v1`
 * whenever a connected Runtime scope is active. Unregisters cleanly on disconnect/revoke,
 * renders zero intrusive UI, and never opens Nimi Center automatically.
 */
export function attachGrocyPantryProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly readState?: () => GrocyState;
    readonly writeState?: (next: GrocyState) => void;
  } = {},
): () => void {
  const readState = options.readState ?? loadGrocyState;
  const writeState = options.writeState ?? saveGrocyState;
  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const candidate = (
      scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
    ).integration;
    if (
      !candidate
      || typeof candidate.registerProvider !== 'function'
      || typeof candidate.pollProvider !== 'function'
      || typeof candidate.completeProvider !== 'function'
      || typeof candidate.unregisterProvider !== 'function'
    ) {
      return;
    }
    const provider = candidate as NimiAppIntegrationProvider;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveGrocyPantryScope(provider, readState, writeState, controller.signal)
      .catch(() => {
        // Provider unavailable or integration.provide not active on this session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onDisconnected = (): void => {
    stopCurrent();
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}

import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';

export type PantryIntegrationClient = Pick<
  NimiElectronAppBusinessServices['integration'],
  'registerProvider' | 'pollProvider' | 'completeProvider' | 'unregisterProvider'
>;

export interface PantryBackendClient {
  apiRequest(
    pathname: string,
    search?: string,
    init?: {
      readonly method?: string;
      readonly body?: string;
      readonly headers?: Record<string, string>;
      readonly signal?: AbortSignal;
    },
  ): Promise<Response>;
}

export const GROCY_PANTRY_INTEGRATION_ID = 'io.github.nimiplatform.grocy.pantry.v1';

interface GrocyRawProduct {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly description?: unknown;
  readonly qu_id_stock?: unknown;
  readonly min_stock_amount?: unknown;
}

interface GrocyRawStockRow {
  readonly product_id?: unknown;
  readonly amount?: unknown;
  readonly amount_aggregated?: unknown;
  readonly amount_opened?: unknown;
  readonly amount_opened_aggregated?: unknown;
  readonly best_before_date?: unknown;
  readonly is_aggregated_amount?: unknown;
  readonly due_type?: unknown;
  readonly product?: GrocyRawProduct | null;
}

interface GrocyRawMissingRow {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly amount_missing?: unknown;
  readonly is_partly_in_stock?: unknown;
}

interface GrocyRawVolatileResponse {
  readonly due_products?: unknown;
  readonly overdue_products?: unknown;
  readonly expired_products?: unknown;
  readonly missing_products?: unknown;
}

export interface PantryStockSummary {
  readonly product_id: number;
  readonly product_name: string;
  readonly amount: number;
  readonly amount_aggregated: number;
  readonly amount_opened: number;
  readonly best_before_date: string | null;
  readonly due_type: number;
  readonly is_aggregated_amount: boolean;
}

export interface PantryMissingProductSummary {
  readonly product_id: number;
  readonly product_name: string;
  readonly amount_missing: number;
  readonly is_partly_in_stock: boolean;
}

export const PANTRY_OPERATIONS = [
  {
    name: 'pantry.list_stock',
    description: 'List active household pantry stock from the local Grocy SQLite database',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
  {
    name: 'pantry.list_expiring_stock',
    description: 'List due-soon, overdue, expired, and missing pantry products from Grocy',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        due_soon_days: { type: 'integer', minimum: 1, maximum: 365 },
      },
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
  {
    name: 'pantry.add_shopping_item',
    description: 'Add a shopping list item or product entry directly to the live Grocy shopping list',
    effect: 'write' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        note: { type: 'string', minLength: 1, maxLength: 500 },
        amount: { type: 'number', exclusiveMinimum: 0, maximum: 100000 },
        product_id: { type: 'integer', minimum: 1 },
      },
      required: ['note'],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
  {
    name: 'pantry.consume_stock',
    description: 'Consume a quantity of a product from Grocy stock',
    effect: 'write' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        product_id: { type: 'integer', minimum: 1 },
        amount: { type: 'number', exclusiveMinimum: 0, maximum: 100000 },
      },
      required: ['product_id', 'amount'],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
] as const;

type PantryOperationName = (typeof PANTRY_OPERATIONS)[number]['name'];
const OPERATION_NAMES = new Set<string>(PANTRY_OPERATIONS.map((op) => op.name));

function toFiniteNumber(value: unknown, fallback = 0): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function normalizeStockRow(raw: unknown): PantryStockSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const row = raw as GrocyRawStockRow;
  const productId = Math.trunc(toFiniteNumber(row.product_id ?? row.product?.id, -1));
  if (!Number.isSafeInteger(productId) || productId < 1) {
    return null;
  }
  const productName = typeof row.product?.name === 'string' && row.product.name.trim()
    ? row.product.name.trim()
    : `Product #${productId}`;
  const bestBefore = typeof row.best_before_date === 'string' && row.best_before_date.trim()
    ? row.best_before_date.trim()
    : null;
  return {
    product_id: productId,
    product_name: productName,
    amount: toFiniteNumber(row.amount, 0),
    amount_aggregated: toFiniteNumber(row.amount_aggregated, toFiniteNumber(row.amount, 0)),
    amount_opened: toFiniteNumber(row.amount_opened, 0),
    best_before_date: bestBefore,
    due_type: Math.trunc(toFiniteNumber(row.due_type, 1)),
    is_aggregated_amount: Boolean(Number(row.is_aggregated_amount ?? 0)),
  };
}

function normalizeStockRows(rawList: unknown): PantryStockSummary[] {
  if (!Array.isArray(rawList)) {
    return [];
  }
  const out: PantryStockSummary[] = [];
  for (const item of rawList) {
    const normalized = normalizeStockRow(item);
    if (normalized) {
      out.push(normalized);
    }
  }
  return out;
}

function normalizeMissingRows(rawList: unknown): PantryMissingProductSummary[] {
  if (!Array.isArray(rawList)) {
    return [];
  }
  const out: PantryMissingProductSummary[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as GrocyRawMissingRow;
    const productId = Math.trunc(toFiniteNumber(row.id, -1));
    if (!Number.isSafeInteger(productId) || productId < 1) continue;
    const productName = typeof row.name === 'string' && row.name.trim()
      ? row.name.trim()
      : `Product #${productId}`;
    out.push({
      product_id: productId,
      product_name: productName,
      amount_missing: toFiniteNumber(row.amount_missing, 0),
      is_partly_in_stock: Boolean(Number(row.is_partly_in_stock ?? 0)),
    });
  }
  return out;
}

function parseJsonObjectInput(rawInputJson: string): Record<string, unknown> {
  const trimmed = rawInputJson.trim();
  if (!trimmed) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('PANTRY_INVALID_INPUT');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('PANTRY_INVALID_INPUT');
  }
  return parsed as Record<string, unknown>;
}

function assertOnlyAllowedKeys(input: Record<string, unknown>, allowed: readonly string[]): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(input)) {
    if (!allowedSet.has(key)) {
      throw new Error('PANTRY_INVALID_INPUT');
    }
  }
}

const MAX_TRACKED_CALL_IDS = 10_000;

export class PantryCompanion {
  private readonly lifetime = new AbortController();
  private target?: string;
  private readonly active = new Map<string, AbortController>();
  private readonly handledCallIds = new Set<string>();
  private readonly canceledCallIds = new Set<string>();

  constructor(
    private readonly integration: PantryIntegrationClient,
    private readonly backend: PantryBackendClient,
  ) {}

  private recordBounded(set: Set<string>, callId: string): void {
    if (set.size >= MAX_TRACKED_CALL_IDS) {
      const oldest = set.values().next().value;
      if (oldest !== undefined) {
        set.delete(oldest);
      }
    }
    set.add(callId);
  }

  getTargetRef(): string | undefined {
    return this.target;
  }

  async serve(): Promise<void> {
    const registration = await this.integration.registerProvider({
      integrationId: GROCY_PANTRY_INTEGRATION_ID,
      displayName: 'Grocy pantry on this PC',
      operations: [...PANTRY_OPERATIONS],
      skill: 'Read active and expiring pantry stock from Grocy, add items to the Grocy shopping list, and record stock consumption. Home grants each operation individually. Do not replay write operations.',
    });
    this.target = registration.targetRef;

    try {
      while (!this.lifetime.signal.aborted) {
        const batch = await this.integration.pollProvider({ waitMs: 25_000 });
        if (this.lifetime.signal.aborted) {
          break;
        }
        for (const canceledCallId of batch.canceledCallIds) {
          this.recordBounded(this.canceledCallIds, canceledCallId);
          this.active.get(canceledCallId)?.abort();
        }
        for (const call of batch.calls) {
          if (this.canceledCallIds.has(call.callId) || this.handledCallIds.has(call.callId)) {
            continue;
          }
          this.recordBounded(this.handledCallIds, call.callId);
          void this.handleCall(call).catch(() => {
            // Invalidated sessions cannot deliver completions.
          });
        }
      }
    } finally {
      this.stop();
      if (this.target) {
        try {
          await this.integration.unregisterProvider({ targetRef: this.target });
        } catch {
          // Ignore unregister failure after session invalidation or shutdown.
        }
      }
    }
  }

  stop(): void {
    this.lifetime.abort();
    for (const controller of this.active.values()) {
      controller.abort();
    }
  }

  async executeOperation(
    operation: PantryOperationName,
    rawInputJson: string,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const input = parseJsonObjectInput(rawInputJson);
    signal.throwIfAborted();

    const apiJson = async (
      pathname: string,
      search = '',
      body?: Record<string, unknown>,
    ): Promise<unknown> => {
      const response = await this.backend.apiRequest(pathname, search, {
        method: body ? 'POST' : 'GET',
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal,
      });
      if (!response.ok) {
        throw new Error(`PANTRY_REQUEST_${response.status}`);
      }
      if (response.status === 204) {
        return {};
      }
      const text = await response.text();
      return text.trim() ? JSON.parse(text) : {};
    };

    switch (operation) {
      case 'pantry.list_stock': {
        assertOnlyAllowedKeys(input, []);
        const raw = await apiJson('/api/stock');
        const items = normalizeStockRows(raw);
        return { items, count: items.length };
      }

      case 'pantry.list_expiring_stock': {
        assertOnlyAllowedKeys(input, ['due_soon_days']);
        let dueSoonDays = 5;
        if (input.due_soon_days !== undefined) {
          if (
            typeof input.due_soon_days !== 'number'
            || !Number.isSafeInteger(input.due_soon_days)
            || input.due_soon_days < 1
            || input.due_soon_days > 365
          ) {
            throw new Error('PANTRY_INVALID_INPUT');
          }
          dueSoonDays = input.due_soon_days;
        }
        const raw = (await apiJson('/api/stock/volatile', `?due_soon_days=${dueSoonDays}`)) as GrocyRawVolatileResponse;
        return {
          due_soon_days: dueSoonDays,
          due_products: normalizeStockRows(raw?.due_products),
          overdue_products: normalizeStockRows(raw?.overdue_products),
          expired_products: normalizeStockRows(raw?.expired_products),
          missing_products: normalizeMissingRows(raw?.missing_products),
        };
      }

      case 'pantry.add_shopping_item': {
        assertOnlyAllowedKeys(input, ['note', 'amount', 'product_id']);
        if (typeof input.note !== 'string') {
          throw new Error('PANTRY_INVALID_INPUT');
        }
        const note = input.note.trim();
        if (!note || note.length > 500) {
          throw new Error('PANTRY_INVALID_INPUT');
        }

        let amount = 1;
        if (input.amount !== undefined) {
          if (
            typeof input.amount !== 'number'
            || !Number.isFinite(input.amount)
            || input.amount <= 0
            || input.amount > 100_000
          ) {
            throw new Error('PANTRY_INVALID_INPUT');
          }
          amount = input.amount;
        }

        if (input.product_id !== undefined) {
          if (
            typeof input.product_id !== 'number'
            || !Number.isSafeInteger(input.product_id)
            || input.product_id < 1
          ) {
            throw new Error('PANTRY_INVALID_INPUT');
          }
          await apiJson('/api/stock/shoppinglist/add-product', '', {
            product_id: input.product_id,
            product_amount: amount,
            note,
            list_id: 1,
          });
          return {
            added: true,
            mode: 'product',
            product_id: input.product_id,
            amount,
            note,
          };
        }

        const created = (await apiJson('/api/objects/shopping_list', '', {
          shopping_list_id: 1,
          note,
          amount,
        })) as { created_object_id?: unknown };

        return {
          added: true,
          mode: 'note',
          created_object_id: toFiniteNumber(created?.created_object_id, 0),
          amount,
          note,
        };
      }

      case 'pantry.consume_stock': {
        assertOnlyAllowedKeys(input, ['product_id', 'amount']);
        if (
          typeof input.product_id !== 'number'
          || !Number.isSafeInteger(input.product_id)
          || input.product_id < 1
        ) {
          throw new Error('PANTRY_INVALID_INPUT');
        }
        if (
          typeof input.amount !== 'number'
          || !Number.isFinite(input.amount)
          || input.amount <= 0
          || input.amount > 100_000
        ) {
          throw new Error('PANTRY_INVALID_INPUT');
        }

        const transactions = await apiJson(`/api/stock/products/${input.product_id}/consume`, '', {
          amount: input.amount,
          transaction_type: 'consume',
          spoiled: false,
        });

        return {
          consumed: true,
          product_id: input.product_id,
          amount: input.amount,
          transactions: Array.isArray(transactions) ? transactions : [],
        };
      }
    }
  }

  private async dispatch(call: NimiIntegrationProviderCall, signal: AbortSignal): Promise<Record<string, unknown>> {
    if (call.targetRef !== this.target || !call.consumerRef || !OPERATION_NAMES.has(call.operation)) {
      throw new Error('PANTRY_OPERATION_UNAVAILABLE');
    }
    return this.executeOperation(call.operation as PantryOperationName, call.inputJson, signal);
  }

  private async handleCall(call: NimiIntegrationProviderCall): Promise<void> {
    if (this.canceledCallIds.has(call.callId) || this.lifetime.signal.aborted) {
      return;
    }
    const controller = new AbortController();
    this.active.set(call.callId, controller);
    try {
      let resultJson = '';
      let errorCode = '';
      try {
        resultJson = JSON.stringify(await this.dispatch(call, controller.signal));
      } catch (error) {
        errorCode = error instanceof Error && /^PANTRY_[A-Z0-9_]+$/u.test(error.message)
          ? error.message
          : 'PANTRY_REQUEST_FAILED';
      }
      if (this.canceledCallIds.has(call.callId) || controller.signal.aborted || this.lifetime.signal.aborted) {
        return;
      }
      await this.integration.completeProvider({
        callId: call.callId,
        resultJson,
        errorCode,
      });
    } finally {
      this.active.delete(call.callId);
    }
  }
}

import {
  isNimiConnectionRequiredResult,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
} from '@nimiplatform/app-shell';
import type { NimiLocalAppTextMessage } from '@nimiplatform/sdk';

export const KITCHEN_ASSISTANT_SLOT_ID = 'kitchen_assistant';
export const MEALIE_INTEGRATION_ID = 'io.github.nimiplatform.mealie.kitchen.v2';

export interface GrocyStockItemView {
  readonly productId: number;
  readonly productName: string;
  readonly amount: number;
  readonly bestBeforeDate: string | null;
}

export interface GrocyMissingItemView {
  readonly productId: number;
  readonly productName: string;
  readonly amountMissing: number;
}

export interface GrocyPantrySnapshot {
  readonly dueSoonDays: number;
  readonly dueProducts: readonly GrocyStockItemView[];
  readonly overdueProducts: readonly GrocyStockItemView[];
  readonly expiredProducts: readonly GrocyStockItemView[];
  readonly missingProducts: readonly GrocyMissingItemView[];
  readonly allStock: readonly GrocyStockItemView[];
}

export interface SuggestedShoppingItem {
  readonly name: string;
  readonly amount: number;
}

export type KitchenAssistantRunResult =
  | {
      readonly status: 'completed';
      readonly text: string;
      readonly suggestedShoppingItems: readonly SuggestedShoppingItem[];
    }
  | {
      readonly status: 'canceled';
      readonly text: string;
    }
  | {
      readonly status: 'connection-required';
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly text: string;
    };

function mapRawStockRows(raw: unknown): GrocyStockItemView[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: GrocyStockItemView[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const product = (rec.product && typeof rec.product === 'object'
      ? rec.product
      : null) as Record<string, unknown> | null;
    const productId = Math.trunc(Number(rec.product_id ?? product?.id ?? 0));
    if (!Number.isSafeInteger(productId) || productId < 1) continue;
    const productName = typeof product?.name === 'string' && product.name.trim()
      ? product.name.trim()
      : `Product #${productId}`;
    const amount = Number(rec.amount ?? 0);
    const bestBeforeDate = typeof rec.best_before_date === 'string' && rec.best_before_date.trim()
      ? rec.best_before_date.trim()
      : null;
    out.push({
      productId,
      productName,
      amount: Number.isFinite(amount) ? amount : 0,
      bestBeforeDate,
    });
  }
  return out;
}

function mapRawMissingRows(raw: unknown): GrocyMissingItemView[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: GrocyMissingItemView[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const productId = Math.trunc(Number(rec.id ?? 0));
    if (!Number.isSafeInteger(productId) || productId < 1) continue;
    const productName = typeof rec.name === 'string' && rec.name.trim()
      ? rec.name.trim()
      : `Product #${productId}`;
    const amountMissing = Number(rec.amount_missing ?? 0);
    out.push({
      productId,
      productName,
      amountMissing: Number.isFinite(amountMissing) ? amountMissing : 0,
    });
  }
  return out;
}

export async function fetchLiveGrocyPantrySnapshot(
  dueSoonDays = 7,
  fetchImpl: typeof fetch = fetch,
): Promise<GrocyPantrySnapshot> {
  const [volatileResp, stockResp] = await Promise.all([
    fetchImpl(`/api/stock/volatile?due_soon_days=${encodeURIComponent(String(dueSoonDays))}`, {
      headers: { Accept: 'application/json' },
    }),
    fetchImpl('/api/stock', {
      headers: { Accept: 'application/json' },
    }),
  ]);

  if (!volatileResp.ok) {
    throw new Error(`Failed to load Grocy volatile stock (HTTP ${volatileResp.status}).`);
  }
  if (!stockResp.ok) {
    throw new Error(`Failed to load Grocy stock overview (HTTP ${stockResp.status}).`);
  }

  const volatileData = (await volatileResp.json()) as Record<string, unknown>;
  const stockData = (await stockResp.json()) as unknown;

  return {
    dueSoonDays,
    dueProducts: mapRawStockRows(volatileData?.due_products),
    overdueProducts: mapRawStockRows(volatileData?.overdue_products),
    expiredProducts: mapRawStockRows(volatileData?.expired_products),
    missingProducts: mapRawMissingRows(volatileData?.missing_products),
    allStock: mapRawStockRows(stockData),
  };
}

export async function addShoppingNoteToGrocy(
  note: string,
  amount = 1,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const trimmed = note.trim();
  if (!trimmed) {
    throw new Error('Shopping item note cannot be empty.');
  }
  const resp = await fetchImpl('/api/objects/shopping_list', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      shopping_list_id: 1,
      note: trimmed,
      amount: Number.isFinite(amount) && amount > 0 ? amount : 1,
    }),
  });
  if (!resp.ok) {
    throw new Error(`Could not add item to Grocy shopping list (HTTP ${resp.status}).`);
  }
}

export function buildKitchenAssistantMessages(
  userPrompt: string,
  snapshot: GrocyPantrySnapshot,
): NimiLocalAppTextMessage[] {
  const fmtList = (items: readonly GrocyStockItemView[]) => (
    items.length > 0
      ? items.map((item) => `- ${item.productName}: qty ${item.amount}${item.bestBeforeDate ? ` (due ${item.bestBeforeDate})` : ''}`).join('\n')
      : '- (none)'
  );
  const missingList = snapshot.missingProducts.length > 0
    ? snapshot.missingProducts.map((item) => `- ${item.productName}: missing ${item.amountMissing}`).join('\n')
    : '- (none)';

  const todayIso = new Date().toISOString().slice(0, 10);
  const systemText = [
    'You are the Grocy AI Kitchen Assistant.',
    `Today is ${todayIso}. Help the household cook practical meals using items that expire soonest first to reduce food waste.`,
    '',
    `Due within ${snapshot.dueSoonDays} days:`,
    fmtList(snapshot.dueProducts),
    '',
    'Overdue items (check freshness first):',
    fmtList(snapshot.overdueProducts),
    '',
    'Expired items (do not recommend eating; flag for disposal/restock):',
    fmtList(snapshot.expiredProducts),
    '',
    'All current pantry stock:',
    fmtList(snapshot.allStock),
    '',
    'Below minimum stock:',
    missingList,
    '',
    'Provide concise, actionable meal or recipe suggestions with clear ingredients and steps.',
    'At the end, if any optional/missing ingredients are needed, include ONE fenced ```json block:',
    '```json',
    '{"missing_ingredients":[{"name":"Fresh Basil","amount":1}]}',
    '```',
  ].join('\n');

  return [
    { role: 'system', text: systemText },
    { role: 'user', text: userPrompt.trim() || 'Suggest 2 zero-waste rescue recipes using my expiring stock first.' },
  ];
}

export function extractSuggestedShoppingItems(outputText: string): SuggestedShoppingItem[] {
  const matches = [...outputText.matchAll(/```json\s*([\s\S]*?)```/giu)];
  if (matches.length === 0) {
    return [];
  }
  const lastMatch = matches[matches.length - 1]?.[1];
  if (!lastMatch) {
    return [];
  }
  try {
    const parsed = JSON.parse(lastMatch) as { missing_ingredients?: unknown };
    if (!Array.isArray(parsed?.missing_ingredients)) {
      return [];
    }
    const items: SuggestedShoppingItem[] = [];
    for (const raw of parsed.missing_ingredients) {
      if (!raw || typeof raw !== 'object') continue;
      const rec = raw as Record<string, unknown>;
      const name = typeof rec.name === 'string' ? rec.name.trim() : '';
      const amount = Number(rec.amount ?? 1);
      if (name && name.length <= 200) {
        items.push({
          name,
          amount: Number.isFinite(amount) && amount > 0 ? amount : 1,
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}

export async function runKitchenAssistantStream(options: {
  readonly prompt: string;
  readonly snapshot: GrocyPantrySnapshot;
  readonly onDelta?: (accumulatedText: string) => void;
  readonly signal?: AbortSignal;
}): Promise<KitchenAssistantRunResult> {
  const runtimeResult = await requireNimiRuntime({
    feature: 'AI Kitchen Assistant',
    action: 'ai',
    slotId: KITCHEN_ASSISTANT_SLOT_ID,
  });

  if (isNimiConnectionRequiredResult(runtimeResult)) {
    return { status: 'connection-required', blocked: runtimeResult };
  }
  if (!runtimeResult.ok) {
    return { status: 'failed', message: 'Nimi Runtime is currently unavailable.', text: '' };
  }

  const { scope } = runtimeResult;
  if (options.signal?.aborted || scope.signal.aborted) {
    return { status: 'canceled', text: '' };
  }

  const messages = buildKitchenAssistantMessages(options.prompt, options.snapshot);
  const stream = await scope.client.ai.text.streamTurn({
    selection: { slotId: KITCHEN_ASSISTANT_SLOT_ID },
    messages,
    temperature: 0.4,
    maxTokens: 1200,
  });

  let accumulated = '';
  let canceled = false;

  const cancelStream = (): void => {
    if (canceled) return;
    canceled = true;
    void Promise.resolve(stream.cancel()).catch(() => undefined);
  };

  options.signal?.addEventListener('abort', cancelStream, { once: true });
  scope.signal.addEventListener('abort', cancelStream, { once: true });

  try {
    for await (const event of stream) {
      if (canceled || options.signal?.aborted || scope.signal.aborted) {
        cancelStream();
        return { status: 'canceled', text: accumulated };
      }
      if (event.type === 'delta') {
        accumulated += event.text;
        options.onDelta?.(accumulated);
      } else if (event.type === 'failed') {
        return {
          status: 'failed',
          message: event.actionHint || event.reasonCode || 'AI generation failed.',
          text: accumulated,
        };
      } else if (event.type === 'completed') {
        break;
      }
    }
    if (canceled || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled', text: accumulated };
    }
    return {
      status: 'completed',
      text: accumulated,
      suggestedShoppingItems: extractSuggestedShoppingItems(accumulated),
    };
  } catch (error) {
    if (canceled || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled', text: accumulated };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : 'AI generation failed.',
      text: accumulated,
    };
  } finally {
    options.signal?.removeEventListener('abort', cancelStream);
    scope.signal.removeEventListener('abort', cancelStream);
  }
}

export async function sendRecipeToMealie(recipeText: string): Promise<{ ok: true; slug: string } | { ok: false; message: string }> {
  const runtimeResult = await requireNimiRuntime({
    feature: 'Send Recipe to Mealie',
    action: 'partners',
  });
  if (!runtimeResult.ok) {
    return { ok: false, message: 'Connect to Nimi Home to send recipes to Mealie.' };
  }
  const { scope } = runtimeResult;
  const catalog = await scope.client.integration.listCatalog();
  const mealieTarget = catalog.find(
    (target) => target.integrationId === MEALIE_INTEGRATION_ID
      && target.permittedOperations.includes('kitchen.import'),
  );
  if (!mealieTarget) {
    return {
      ok: false,
      message: 'Mealie kitchen.import is not connected or permitted in Nimi Home yet.',
    };
  }
  let result = await scope.client.integration.invoke({
    targetRef: mealieTarget.targetRef,
    operation: 'kitchen.import',
    inputJson: JSON.stringify({ source: recipeText.slice(0, 48_000) }),
  });
  const deadline = Date.now() + 180_000;
  while (result.status === 'accepted' && Date.now() < deadline) {
    if (scope.signal.aborted) {
      return { ok: false, message: 'Mealie import canceled because the session ended.' };
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (scope.signal.aborted) {
      return { ok: false, message: 'Mealie import canceled because the session ended.' };
    }
    result = await scope.client.integration.getCall({ callId: result.callId });
  }
  if (result.status !== 'completed') {
    return {
      ok: false,
      message: result.errorCode || `Mealie import ended with status: ${result.status}`,
    };
  }
  try {
    const parsed = JSON.parse(result.resultJson || '{}') as { slug?: unknown };
    return { ok: true, slug: typeof parsed.slug === 'string' ? parsed.slug : '' };
  } catch {
    return { ok: true, slug: '' };
  }
}

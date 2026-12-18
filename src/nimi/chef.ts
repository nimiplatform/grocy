import type {
  NimiDocumentOcr,
  NimiLocalAppArtifactUploadMime,
  NimiLocalAppScenarioJobEvent,
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import {
  addDaysToIso,
  createId,
  getTodayIso,
  isValidIsoDate,
} from '../grocy/stockMath';
import type {
  Product,
  StockJournalEntry,
  StockOverviewRow,
  StorageLocation,
} from '../grocy/types';
import {
  guardNimiRuntime,
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  type NimiRequireRuntimeBlockedResult,
} from './runtime';

export const CHEF_SLOT_ID = 'chef';
export const OCR_SLOT_ID = 'ocr';

export interface RescueMealSuggestion {
  readonly id: string;
  readonly title: string;
  readonly prepMinutes: number;
  readonly summary: string;
  readonly usesExpiring: readonly string[];
  readonly missingIngredients: readonly {
    readonly name: string;
    readonly amount: number;
    readonly unit: string;
  }[];
  readonly steps: readonly string[];
}

export interface ParsedPurchaseDraft {
  readonly id: string;
  readonly productName: string;
  readonly matchedProductId: string | null;
  readonly amount: number;
  readonly unit: string;
  readonly price: number;
  readonly bestBeforeDate: string;
  readonly locationId: string;
  readonly store: string;
  readonly note: string;
  readonly selected: boolean;
}

export interface RestockSuggestion {
  readonly id: string;
  readonly name: string;
  readonly productId: string | null;
  readonly amount: number;
  readonly unit: string;
  readonly reason: string;
  readonly priority: 'high' | 'medium' | 'low';
  readonly selected: boolean;
}

export type RescueMealOutcome =
  | { readonly status: 'completed'; readonly meals: readonly RescueMealSuggestion[]; readonly rawText: string }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

export type ReceiptParseOutcome =
  | { readonly status: 'completed'; readonly drafts: readonly ParsedPurchaseDraft[]; readonly rawText: string }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

export type SmartRestockOutcome =
  | { readonly status: 'completed'; readonly suggestions: readonly RestockSuggestion[]; readonly rawText: string }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

export type ReceiptOcrOutcome =
  | { readonly status: 'completed'; readonly text: string }
  | { readonly status: 'cancelled' }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string };

type RawStreamOutcome =
  | { readonly status: 'completed'; readonly text: string }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

async function runChefTextStream(input: {
  readonly feature: string;
  readonly messages: NimiLocalAppTextMessage[];
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<RawStreamOutcome> {
  const guard = await guardNimiRuntime({
    feature: input.feature,
    action: 'ai',
    slotId: CHEF_SLOT_ID,
  });
  if (!guard.ok) {
    return { status: 'connection-required', blocked: guard };
  }

  const scope = guard.scope;
  if (scope.signal.aborted || input.signal?.aborted) {
    return { status: 'cancelled', partialText: '' };
  }

  let cancelled = false;
  let streamCancel: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void streamCancel?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  const onCallerAbort = () => triggerCancel();
  const onScopeAbort = () => triggerCancel();
  input.signal?.addEventListener('abort', onCallerAbort, { once: true });
  scope.signal.addEventListener('abort', onScopeAbort, { once: true });

  let accumulated = '';
  let sawTerminal = false;

  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: CHEF_SLOT_ID },
      messages: input.messages,
      ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
      ...(input.maxTokens !== undefined ? { maxTokens: input.maxTokens } : {}),
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    streamCancel = () => stream.cancel();

    if (cancelled || scope.signal.aborted || input.signal?.aborted) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (cancelled || scope.signal.aborted || input.signal?.aborted) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: accumulated };
      }
      if (event.type === 'delta') {
        accumulated += event.text;
        input.onDelta?.(event.text, accumulated);
      } else if (event.type === 'completed') {
        sawTerminal = true;
        return { status: 'completed', text: accumulated };
      } else if (event.type === 'failed') {
        sawTerminal = true;
        const message = event.actionHint
          ? `${event.reasonCode}: ${event.actionHint}`
          : `AI generation failed (${event.reasonCode})`;
        return { status: 'failed', message, partialText: accumulated };
      }
    }

    if (!sawTerminal) {
      if (cancelled) {
        return { status: 'cancelled', partialText: accumulated };
      }
      if (accumulated.trim().length > 0) {
        return { status: 'completed', text: accumulated };
      }
      return {
        status: 'failed',
        message: 'Stream ended before returning text.',
        partialText: accumulated,
      };
    }

    return { status: 'completed', text: accumulated };
  } catch (error) {
    if (cancelled || scope.signal.aborted || input.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }
    if (isNimiConnectionRequiredResult(error)) {
      return { status: 'connection-required', blocked: error };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      partialText: accumulated,
    };
  } finally {
    unregister();
    input.signal?.removeEventListener('abort', onCallerAbort);
    scope.signal.removeEventListener('abort', onScopeAbort);
  }
}

function extractJsonValue(rawText: string): unknown {
  const fencedMatches = [...rawText.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (const match of fencedMatches) {
    const body = match[1]?.trim();
    if (!body) continue;
    try {
      return JSON.parse(body);
    } catch {
      // Try next code fence.
    }
  }

  const trimmed = rawText.trim();
  const objStart = trimmed.indexOf('{');
  const arrStart = trimmed.indexOf('[');
  const candidates: string[] = [];
  if (objStart >= 0 && trimmed.lastIndexOf('}') > objStart) {
    candidates.push(trimmed.slice(objStart, trimmed.lastIndexOf('}') + 1));
  }
  if (arrStart >= 0 && trimmed.lastIndexOf(']') > arrStart) {
    candidates.push(trimmed.slice(arrStart, trimmed.lastIndexOf(']') + 1));
  }
  candidates.sort((a, b) => b.length - a.length);

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Continue trying fallback candidates.
    }
  }

  return null;
}

function normalizeLookupKey(text: string): string {
  return text.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/gu, ' ').trim();
}

function matchProductByName(name: string, products: readonly Product[]): Product | null {
  const needle = normalizeLookupKey(name);
  if (!needle) return null;
  const exact = products.find((p) => normalizeLookupKey(p.name) === needle);
  if (exact) return exact;
  return (
    products.find((p) => {
      const key = normalizeLookupKey(p.name);
      return key.includes(needle) || needle.includes(key);
    }) ?? null
  );
}

function inferLocationId(
  hint: string | undefined,
  productName: string,
  matchedProduct: Product | null,
  locations: readonly StorageLocation[],
): string {
  if (hint) {
    const needle = normalizeLookupKey(hint);
    const byId = locations.find((l) => l.id === hint);
    if (byId) return byId.id;
    const byName = locations.find((l) => normalizeLookupKey(l.name) === needle);
    if (byName) return byName.id;
  }
  if (matchedProduct) return matchedProduct.defaultLocationId;

  const lower = productName.toLowerCase();
  const freezer = locations.find((l) => l.isFreezer || /freez/i.test(l.name));
  const fridge = locations.find((l) => /fridge|refrig/i.test(l.name));
  const pantry = locations.find((l) => /pantry|dry|cupboard/i.test(l.name));

  if (freezer && /frozen|ice cream|edamame|peas|sorbet/i.test(lower)) {
    return freezer.id;
  }
  if (
    fridge
    && /milk|yogurt|cheese|egg|butter|cream|salmon|chicken|beef|pork|tofu|spinach|lettuce|berry|berries|tomato|herb|cilantro|parsley|salad|juice|broccoli|carrot/i.test(
      lower,
    )
  ) {
    return fridge.id;
  }
  return pantry?.id ?? locations[0]?.id ?? 'loc-pantry';
}

function inferDefaultBestBeforeDays(
  productName: string,
  matchedProduct: Product | null,
  locationId: string,
  locations: readonly StorageLocation[],
): number {
  if (matchedProduct && matchedProduct.defaultBestBeforeDays > 0) {
    return matchedProduct.defaultBestBeforeDays;
  }
  const loc = locations.find((l) => l.id === locationId);
  if (loc?.isFreezer) return 120;
  const lower = productName.toLowerCase();
  if (/salmon|fish|shrimp|chicken|ground beef|meat|spinach|berries|cilantro|basil/i.test(lower)) {
    return 4;
  }
  if (/milk|yogurt|bread|sourdough|tomato|lettuce|avocado|cream/i.test(lower)) {
    return 7;
  }
  if (/egg|cheese|butter|apple|carrot|onion/i.test(lower)) {
    return 21;
  }
  return 90;
}

export function buildRescueMealMessages(input: {
  readonly expiringRows: readonly StockOverviewRow[];
  readonly pantryRows: readonly StockOverviewRow[];
  readonly preference: string;
  readonly todayIso?: string;
}): NimiLocalAppTextMessage[] {
  const todayIso = input.todayIso ?? getTodayIso();
  const expiringLines = input.expiringRows.map(
    (r) =>
      `- ${r.product.name}: ${r.totalAmount} ${r.product.unit} (${r.locationsInStock.join(', ')}, status=${r.dueStatus}, due=${r.nextDueDate ?? 'n/a'})`,
  );
  const pantryLines = input.pantryRows
    .filter((r) => r.totalAmount > 0 && !input.expiringRows.some((e) => e.product.id === r.product.id))
    .slice(0, 15)
    .map((r) => `- ${r.product.name}: ${r.totalAmount} ${r.product.unit}`);

  const systemPrompt = [
    'You are Grocy AI Kitchen & Pantry Assistant, a zero-waste home chef.',
    'Design 2 or 3 practical rescue meals that prioritize soon-to-expire and overdue fridge/pantry ingredients so nothing goes to waste.',
    'Respond ONLY with a single JSON object matching this exact schema (no prose outside JSON):',
    '{',
    '  "meals": [',
    '    {',
    '      "title": "Short appetizing meal title",',
    '      "prepMinutes": 25,',
    '      "summary": "1-sentence description explaining what gets rescued",',
    '      "usesExpiring": ["Exact expiring item name 1", "Item 2"],',
    '      "missingIngredients": [{"name": "Lemon", "amount": 1, "unit": "Piece"}],',
    '      "steps": ["Concise step 1", "Concise step 2", "Concise step 3"]',
    '    }',
    '  ]',
    '}',
  ].join('\n');

  const userLines = [
    `Today: ${todayIso}`,
    input.preference.trim() ? `Household preference: ${input.preference.trim()}` : 'Preference: Quick, practical weeknight zero-waste meals.',
    'Priority expiring / overdue items to rescue first:',
    expiringLines.length > 0 ? expiringLines.join('\n') : '- None urgent; use fresh stocked items below.',
    pantryLines.length > 0 ? `\nOther stocked staples on hand:\n${pantryLines.join('\n')}` : '',
  ].filter(Boolean);

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userLines.join('\n') },
  ];
}

export function parseRescueMealPlanOutput(rawText: string): RescueMealSuggestion[] {
  const parsed = extractJsonValue(rawText);
  const rawMeals = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { meals?: unknown }).meals)
      ? ((parsed as { meals: unknown[] }).meals)
      : [];

  const meals: RescueMealSuggestion[] = [];
  for (const item of rawMeals) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    if (!title) continue;

    const prepMinutes =
      typeof rec.prepMinutes === 'number' && Number.isFinite(rec.prepMinutes) && rec.prepMinutes > 0
        ? Math.round(rec.prepMinutes)
        : 25;
    const summary = typeof rec.summary === 'string' ? rec.summary.trim() : '';
    const usesExpiring = Array.isArray(rec.usesExpiring)
      ? rec.usesExpiring.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim())
      : [];
    const missingIngredients = Array.isArray(rec.missingIngredients)
      ? rec.missingIngredients
          .map((ing) => {
            if (typeof ing === 'string' && ing.trim()) {
              return { name: ing.trim(), amount: 1, unit: 'Piece' };
            }
            if (ing && typeof ing === 'object') {
              const r = ing as Record<string, unknown>;
              const name = typeof r.name === 'string' ? r.name.trim() : '';
              if (!name) return null;
              const amount =
                typeof r.amount === 'number' && Number.isFinite(r.amount) && r.amount > 0
                  ? r.amount
                  : 1;
              const unit = typeof r.unit === 'string' && r.unit.trim() ? r.unit.trim() : 'Piece';
              return { name, amount, unit };
            }
            return null;
          })
          .filter((x): x is { name: string; amount: number; unit: string } => x !== null)
      : [];
    const steps = Array.isArray(rec.steps)
      ? rec.steps.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim())
      : [];

    meals.push({
      id: createId('meal'),
      title,
      prepMinutes,
      summary,
      usesExpiring,
      missingIngredients,
      steps,
    });
  }

  if (meals.length > 0) return meals;

  // Fallback for non-JSON markdown responses so users still get a usable card.
  const trimmed = rawText.trim();
  if (!trimmed) return [];
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const title = lines[0]!.replace(/^#+\s*|\*\*/g, '').slice(0, 80) || 'Zero-Waste Rescue Meal';
  return [
    {
      id: createId('meal'),
      title,
      prepMinutes: 25,
      summary: lines[1]?.replace(/^[-*]\s*/, '') ?? '',
      usesExpiring: [],
      missingIngredients: [],
      steps: lines.slice(1).map((l) => l.replace(/^[-*\d.)\s]+/, '').trim()).filter(Boolean),
    },
  ];
}

export async function streamRescueMealPlan(input: {
  readonly expiringRows: readonly StockOverviewRow[];
  readonly pantryRows: readonly StockOverviewRow[];
  readonly preference: string;
  readonly todayIso?: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<RescueMealOutcome> {
  const messages = buildRescueMealMessages(input);
  const result = await runChefTextStream({
    feature: 'Zero-Waste Rescue Meal Planner',
    messages,
    temperature: 0.6,
    maxTokens: 1400,
    signal: input.signal,
    onDelta: input.onDelta,
  });

  if (result.status !== 'completed') return result;

  return {
    status: 'completed',
    meals: parseRescueMealPlanOutput(result.text),
    rawText: result.text,
  };
}

export function buildReceiptParseMessages(input: {
  readonly receiptText: string;
  readonly products: readonly Product[];
  readonly locations: readonly StorageLocation[];
  readonly todayIso?: string;
}): NimiLocalAppTextMessage[] {
  const todayIso = input.todayIso ?? getTodayIso();
  const knownProducts = input.products
    .slice(0, 40)
    .map((p) => `${p.name} (unit=${p.unit}, defaultDays=${p.defaultBestBeforeDays})`)
    .join('; ');
  const locationNames = input.locations.map((l) => l.name).join(', ');

  const systemPrompt = [
    'You are Grocy Receipt Parser. Convert grocery receipts or purchase notes into structured Grocy Purchase entries.',
    'Ignore taxes, subtotals, loyalty discounts, change due, and store footer lines.',
    'Match product names to existing Grocy master products whenever clearly the same item.',
    `Estimate realistic ISO bestBeforeDate (YYYY-MM-DD) relative to today (${todayIso}) if not printed on the receipt.`,
    `Choose locationName from: ${locationNames}.`,
    'Respond ONLY with a single JSON object matching this exact schema:',
    '{',
    '  "store": "Store name or empty string",',
    '  "items": [',
    '    {',
    '      "productName": "Whole Milk",',
    '      "amount": 2,',
    '      "unit": "Carton",',
    '      "price": 4.25,',
    '      "bestBeforeDate": "YYYY-MM-DD",',
    '      "locationName": "Fridge",',
    '      "note": ""',
    '    }',
    '  ]',
    '}',
  ].join('\n');

  const userPrompt = [
    `Today: ${todayIso}`,
    knownProducts ? `Existing Grocy products: ${knownProducts}` : '',
    `Receipt / shopping text:\n${input.receiptText.trim()}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userPrompt },
  ];
}

export function parseReceiptPurchasesOutput(
  rawText: string,
  products: readonly Product[],
  locations: readonly StorageLocation[],
  todayIso: string = getTodayIso(),
): ParsedPurchaseDraft[] {
  const parsed = extractJsonValue(rawText);
  const storeFromRoot =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof (parsed as { store?: unknown }).store === 'string'
      ? (parsed as { store: string }).store.trim()
      : '';

  const rawItems = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
      ? ((parsed as { items: unknown[] }).items)
      : [];

  const drafts: ParsedPurchaseDraft[] = [];

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const rawName =
      typeof rec.productName === 'string'
        ? rec.productName.trim()
        : typeof rec.name === 'string'
          ? rec.name.trim()
          : '';
    if (!rawName) continue;

    const matched = matchProductByName(rawName, products);
    const amountRaw =
      typeof rec.amount === 'number'
        ? rec.amount
        : typeof rec.quantity === 'number'
          ? rec.quantity
          : Number.parseFloat(String(rec.amount ?? rec.quantity ?? '1'));
    const amount = Number.isFinite(amountRaw) && amountRaw > 0 ? Math.round(amountRaw * 100) / 100 : 1;

    const unit =
      (typeof rec.unit === 'string' && rec.unit.trim()) || matched?.unit || 'Piece';

    const priceRaw =
      typeof rec.price === 'number'
        ? rec.price
        : Number.parseFloat(String(rec.price ?? rec.unitPrice ?? '0').replace(/[^0-9.]/g, ''));
    const price =
      Number.isFinite(priceRaw) && priceRaw >= 0
        ? Math.round(priceRaw * 100) / 100
        : matched?.lastUnitPrice ?? 0;

    const locationHint =
      typeof rec.locationName === 'string'
        ? rec.locationName
        : typeof rec.locationId === 'string'
          ? rec.locationId
          : undefined;
    const locationId = inferLocationId(locationHint, rawName, matched, locations);

    const rawDue = typeof rec.bestBeforeDate === 'string' ? rec.bestBeforeDate.trim() : '';
    const bestBeforeDate = isValidIsoDate(rawDue)
      ? rawDue
      : addDaysToIso(todayIso, inferDefaultBestBeforeDays(rawName, matched, locationId, locations));

    const store =
      (typeof rec.store === 'string' && rec.store.trim()) || storeFromRoot;
    const note = typeof rec.note === 'string' ? rec.note.trim() : '';

    drafts.push({
      id: createId('draft'),
      productName: matched?.name ?? rawName,
      matchedProductId: matched?.id ?? null,
      amount,
      unit,
      price,
      bestBeforeDate,
      locationId,
      store,
      note,
      selected: true,
    });
  }

  if (drafts.length > 0) return drafts;

  // Deterministic line fallback when model returns plain lines like "2x Whole Milk $4.25"
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, '').trim())
    .filter((line) => line.length >= 2 && !/^(subtotal|total|tax|visa|mastercard|change|thank)/i.test(line));

  for (const line of lines.slice(0, 20)) {
    const priceMatch = line.match(/(?:[$€£¥])\s*([0-9]+(?:\.[0-9]{1,2})?)/);
    const price = priceMatch ? Number.parseFloat(priceMatch[1]!) : 0;
    const withoutPrice = line.replace(/(?:[$€£¥])\s*[0-9]+(?:\.[0-9]{1,2})?/g, '').trim();
    const qtyMatch = withoutPrice.match(/^(\d+(?:\.\d+)?)\s*[x×]?\s+(.+)$/i);
    const amount = qtyMatch ? Math.max(0.1, Number.parseFloat(qtyMatch[1]!)) : 1;
    const productName = (qtyMatch ? qtyMatch[2]! : withoutPrice).replace(/[-–—]+$/, '').trim();
    if (!productName) continue;

    const matched = matchProductByName(productName, products);
    const locationId = inferLocationId(undefined, productName, matched, locations);
    const bestBeforeDate = addDaysToIso(
      todayIso,
      inferDefaultBestBeforeDays(productName, matched, locationId, locations),
    );

    drafts.push({
      id: createId('draft'),
      productName: matched?.name ?? productName,
      matchedProductId: matched?.id ?? null,
      amount,
      unit: matched?.unit ?? 'Piece',
      price: Number.isFinite(price) && price > 0 ? price : matched?.lastUnitPrice ?? 0,
      bestBeforeDate,
      locationId,
      store: '',
      note: '',
      selected: true,
    });
  }

  return drafts;
}

export async function streamParseReceiptPurchases(input: {
  readonly receiptText: string;
  readonly products: readonly Product[];
  readonly locations: readonly StorageLocation[];
  readonly todayIso?: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<ReceiptParseOutcome> {
  const messages = buildReceiptParseMessages(input);
  const result = await runChefTextStream({
    feature: 'Receipt to Purchase Parser',
    messages,
    temperature: 0.2,
    maxTokens: 1400,
    signal: input.signal,
    onDelta: input.onDelta,
  });

  if (result.status !== 'completed') return result;

  return {
    status: 'completed',
    drafts: parseReceiptPurchasesOutput(
      result.text,
      input.products,
      input.locations,
      input.todayIso ?? getTodayIso(),
    ),
    rawText: result.text,
  };
}

export function buildSmartRestockMessages(input: {
  readonly rows: readonly StockOverviewRow[];
  readonly recentJournal: readonly StockJournalEntry[];
  readonly goalNote: string;
}): NimiLocalAppTextMessage[] {
  const lowOrExpiring = input.rows
    .filter((r) => r.isBelowMinStock || r.dueStatus === 'expired' || r.dueStatus === 'overdue' || r.dueStatus === 'due-soon')
    .map(
      (r) =>
        `- ${r.product.name}: inStock=${r.totalAmount} ${r.product.unit}, minStock=${r.product.minStockAmount}, status=${r.dueStatus}`,
    );

  const recentConsumed = input.recentJournal
    .filter((j) => j.transactionType === 'consume' || j.transactionType === 'spoil')
    .slice(0, 10)
    .map((j) => `- ${j.productName} (${j.transactionType} ${j.amount} ${j.unit})`);

  const systemPrompt = [
    'You are Grocy Smart Restock Planner.',
    'Generate a prioritized restock shopping list based on below-minimum stock, expiring/overdue items, and recent household consumption.',
    'Respond ONLY with a single JSON object matching this exact schema:',
    '{',
    '  "items": [',
    '    {',
    '      "name": "Whole Milk",',
    '      "amount": 2,',
    '      "unit": "Carton",',
    '      "priority": "high",',
    '      "reason": "Below minimum stock (1/2) and current carton expires in 3 days"',
    '    }',
    '  ]',
    '}',
  ].join('\n');

  const userLines = [
    input.goalNote.trim() ? `Household note: ${input.goalNote.trim()}` : 'Goal: Balanced weekly restock without overbuying.',
    'Low stock & expiring items:',
    lowOrExpiring.length > 0 ? lowOrExpiring.join('\n') : '- Stock looks healthy.',
    recentConsumed.length > 0 ? `\nRecently consumed/spoiled:\n${recentConsumed.join('\n')}` : '',
  ].filter(Boolean);

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userLines.join('\n') },
  ];
}

export function parseSmartRestockOutput(
  rawText: string,
  products: readonly Product[],
): RestockSuggestion[] {
  const parsed = extractJsonValue(rawText);
  const rawItems = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
      ? ((parsed as { items: unknown[] }).items)
      : [];

  const suggestions: RestockSuggestion[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const rawName = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!rawName) continue;
    const matched = matchProductByName(rawName, products);
    const amountRaw = typeof rec.amount === 'number' ? rec.amount : Number.parseFloat(String(rec.amount ?? '1'));
    const amount = Number.isFinite(amountRaw) && amountRaw > 0 ? Math.round(amountRaw * 100) / 100 : 1;
    const unit = (typeof rec.unit === 'string' && rec.unit.trim()) || matched?.unit || 'Piece';
    const rawPriority = typeof rec.priority === 'string' ? rec.priority.toLowerCase() : 'medium';
    const priority: RestockSuggestion['priority'] =
      rawPriority === 'high' || rawPriority === 'low' ? rawPriority : 'medium';
    const reason = typeof rec.reason === 'string' ? rec.reason.trim() : 'Recommended restock';

    suggestions.push({
      id: createId('restock'),
      name: matched?.name ?? rawName,
      productId: matched?.id ?? null,
      amount,
      unit,
      reason,
      priority,
      selected: true,
    });
  }

  return suggestions;
}

export async function streamSmartRestockList(input: {
  readonly rows: readonly StockOverviewRow[];
  readonly recentJournal: readonly StockJournalEntry[];
  readonly goalNote: string;
  readonly products: readonly Product[];
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<SmartRestockOutcome> {
  const messages = buildSmartRestockMessages(input);
  const result = await runChefTextStream({
    feature: 'Smart Restock Shopping Planner',
    messages,
    temperature: 0.4,
    maxTokens: 1200,
    signal: input.signal,
    onDelta: input.onDelta,
  });

  if (result.status !== 'completed') return result;

  return {
    status: 'completed',
    suggestions: parseSmartRestockOutput(result.text, input.products),
    rawText: result.text,
  };
}

export function formatDocumentOcrText(doc: NimiDocumentOcr | undefined | null): string {
  if (!doc || !Array.isArray(doc.words) || doc.words.length === 0) {
    return '';
  }
  const lineBuckets = new Map<string, Array<{ text: string; x1: number }>>();
  const orderedKeys: Array<{ key: string; blockIndex: number; lineIndex: number }> = [];

  for (const word of doc.words) {
    const cleaned = word.text.trim();
    if (!cleaned) continue;
    const key = `${word.blockIndex}:${word.lineIndex}`;
    let bucket = lineBuckets.get(key);
    if (!bucket) {
      bucket = [];
      lineBuckets.set(key, bucket);
      orderedKeys.push({ key, blockIndex: word.blockIndex, lineIndex: word.lineIndex });
    }
    bucket.push({ text: cleaned, x1: word.box.x1 });
  }

  orderedKeys.sort((a, b) =>
    a.blockIndex !== b.blockIndex ? a.blockIndex - b.blockIndex : a.lineIndex - b.lineIndex,
  );

  return orderedKeys
    .map(({ key }) => {
      const words = lineBuckets.get(key) ?? [];
      words.sort((a, b) => a.x1 - b.x1);
      return words.map((w) => w.text).join(' ');
    })
    .filter(Boolean)
    .join('\n')
    .trim();
}

export async function runReceiptPhotoOcr(input: {
  readonly fileBytes: Uint8Array;
  readonly mimeType: Extract<
    NimiLocalAppArtifactUploadMime,
    'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
  >;
  readonly signal?: AbortSignal;
}): Promise<ReceiptOcrOutcome> {
  const guard = await guardNimiRuntime({
    feature: 'Receipt Photo OCR',
    action: 'ai',
    slotId: OCR_SLOT_ID,
  });

  if (!guard.ok) {
    return { status: 'connection-required', blocked: guard };
  }

  const scope = guard.scope;
  if (input.signal?.aborted || scope.signal.aborted) {
    return { status: 'cancelled' };
  }

  let activeJobId: string | null = null;
  let subCancel: (() => Promise<void>) | null = null;
  let cancelled = false;

  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void subCancel?.().catch(() => undefined);
    if (activeJobId) {
      const id = activeJobId;
      activeJobId = null;
      void scope.client.ai.scenarioJobs.cancel(id, 'user_cancelled').catch(() => undefined);
    }
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  const onAbort = () => triggerCancel();
  input.signal?.addEventListener('abort', onAbort, { once: true });
  scope.signal.addEventListener('abort', onAbort, { once: true });

  try {
    const uploaded = await scope.client.ai.artifacts.uploadStream({
      body: input.fileBytes,
      mimeType: input.mimeType,
      signal: input.signal,
    });

    if (cancelled || input.signal?.aborted || scope.signal.aborted) {
      return { status: 'cancelled' };
    }

    const submitted = await scope.client.ai.scenarioJobs.submit(
      {
        type: 'document-ocr',
        imageArtifactId: uploaded.artifactId,
        languages: ['en', 'zh'],
      },
      {
        selection: { slotId: OCR_SLOT_ID },
      },
    );

    const jobId = submitted.job.jobId;
    activeJobId = jobId;

    if (
      submitted.job.status !== 'completed'
      && submitted.job.status !== 'failed'
      && submitted.job.status !== 'canceled'
      && submitted.job.status !== 'timeout'
    ) {
      const sub = await scope.client.ai.scenarioJobs.subscribe(jobId);
      subCancel = () => sub.cancel();

      for await (const event of sub as AsyncIterable<NimiLocalAppScenarioJobEvent>) {
        if (cancelled || input.signal?.aborted || scope.signal.aborted) {
          await sub.cancel().catch(() => undefined);
          return { status: 'cancelled' };
        }
        if (event.eventType === 'completed') {
          break;
        }
        if (
          event.eventType === 'failed'
          || event.eventType === 'canceled'
          || event.eventType === 'timeout'
        ) {
          activeJobId = null;
          return event.eventType === 'canceled'
            ? { status: 'cancelled' }
            : { status: 'failed', message: `Receipt OCR ${event.eventType}.` };
        }
      }
    }

    activeJobId = null;
    if (cancelled || input.signal?.aborted || scope.signal.aborted) {
      return { status: 'cancelled' };
    }

    const result = await scope.client.ai.scenarioJobs.get(jobId);
    const extractedText = formatDocumentOcrText(result.documentOcr);
    if (!extractedText) {
      return {
        status: 'failed',
        message: 'No readable receipt text was detected in that image.',
      };
    }

    return { status: 'completed', text: extractedText };
  } catch (error) {
    if (cancelled || input.signal?.aborted || scope.signal.aborted) {
      return { status: 'cancelled' };
    }
    if (isNimiConnectionRequiredResult(error)) {
      return { status: 'connection-required', blocked: error };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : 'Receipt OCR failed.',
    };
  } finally {
    unregister();
    input.signal?.removeEventListener('abort', onAbort);
    scope.signal?.removeEventListener('abort', onAbort);
  }
}

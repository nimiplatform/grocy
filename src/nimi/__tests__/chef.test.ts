import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NimiDocumentOcr } from '@nimiplatform/sdk/app';
import { createStarterGrocyState } from '../../grocy/starterData';
import { computeStockOverview } from '../../grocy/stockMath';
import {
  CHEF_SLOT_ID,
  formatDocumentOcrText,
  OCR_SLOT_ID,
  parseReceiptPurchasesOutput,
  parseRescueMealPlanOutput,
  parseSmartRestockOutput,
  runReceiptPhotoOcr,
  streamParseReceiptPurchases,
  streamRescueMealPlan,
} from '../chef';
import {
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  setRequireRuntimeOverride,
} from '../runtime';

const FIXED_TODAY = '2026-05-10';

afterEach(() => {
  setRequireRuntimeOverride(null);
});

describe('Grocy AI Kitchen chef & receipt OCR helpers', () => {
  it('parses structured JSON zero-waste rescue meal plans and falls back gracefully', () => {
    const jsonOutput = [
      '```json',
      JSON.stringify({
        meals: [
          {
            title: 'Pan-Seared Salmon with Garlicky Spinach & Yogurt Herb Sauce',
            prepMinutes: 20,
            summary: 'Uses expiring salmon fillets, baby spinach, and Greek yogurt.',
            usesExpiring: ['Fresh Salmon Fillets', 'Organic Baby Spinach', 'Plain Greek Yogurt'],
            missingIngredients: [{ name: 'Fresh Lemon', amount: 1, unit: 'Piece' }],
            steps: ['Sear salmon skin-side down', 'Wilt spinach with garlic', 'Top with yogurt sauce'],
          },
        ],
      }),
      '```',
    ].join('\n');

    const meals = parseRescueMealPlanOutput(jsonOutput);
    expect(meals).toHaveLength(1);
    expect(meals[0]?.title).toContain('Pan-Seared Salmon');
    expect(meals[0]?.usesExpiring).toContain('Organic Baby Spinach');
    expect(meals[0]?.missingIngredients[0]?.name).toBe('Fresh Lemon');

    const fallback = parseRescueMealPlanOutput('Quick Spinach Scramble\n- Whisk eggs\n- Fold in spinach');
    expect(fallback).toHaveLength(1);
    expect(fallback[0]?.title).toBe('Quick Spinach Scramble');
  });

  it('parses grocery receipts into structured Purchase drafts matched to Grocy products and locations', () => {
    const state = createStarterGrocyState(FIXED_TODAY);
    const jsonReceipt = JSON.stringify({
      store: "Trader Joe's",
      items: [
        {
          productName: 'Whole Milk',
          amount: 2,
          unit: 'Carton',
          price: 4.25,
          bestBeforeDate: '2026-05-17',
          locationName: 'Fridge',
        },
        {
          productName: 'Frozen Mango Chunks',
          amount: 1,
          unit: 'Bag',
          price: 3.99,
        },
      ],
    });

    const drafts = parseReceiptPurchasesOutput(
      jsonReceipt,
      state.products,
      state.locations,
      FIXED_TODAY,
    );
    expect(drafts).toHaveLength(2);
    expect(drafts[0]?.matchedProductId).toBe('prod-milk');
    expect(drafts[0]?.locationId).toBe('loc-fridge');
    expect(drafts[0]?.store).toBe("Trader Joe's");
    expect(drafts[1]?.matchedProductId).toBeNull();
    expect(drafts[1]?.locationId).toBe('loc-freezer');

    // Plain-text fallback
    const plainDrafts = parseReceiptPurchasesOutput(
      '2x Organic Baby Spinach $3.49\n1x Sourdough Bread $5.50',
      state.products,
      state.locations,
      FIXED_TODAY,
    );
    expect(plainDrafts).toHaveLength(2);
    expect(plainDrafts[0]?.matchedProductId).toBe('prod-spinach');
    expect(plainDrafts[0]?.amount).toBe(2);
  });

  it('parses smart restock recommendations and matches existing products', () => {
    const state = createStarterGrocyState(FIXED_TODAY);
    const out = parseSmartRestockOutput(
      JSON.stringify({
        items: [
          {
            name: 'Extra Virgin Olive Oil',
            amount: 1,
            unit: 'Bottle',
            priority: 'high',
            reason: 'Out of stock (0/1)',
          },
        ],
      }),
      state.products,
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.productId).toBe('prod-olive-oil');
    expect(out[0]?.priority).toBe('high');
  });

  it('streams rescue meals via chef slot and returns connection-required silently when disconnected', async () => {
    const state = createStarterGrocyState(FIXED_TODAY);
    const rows = computeStockOverview(state, FIXED_TODAY);

    setRequireRuntimeOverride(async (opts) => {
      expect(opts?.slotId).toBe(CHEF_SLOT_ID);
      return {
        ok: false,
        reason: 'Connect Nimi PC first',
        reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
        prompted: true,
      } as never;
    });

    const blocked = await streamRescueMealPlan({
      expiringRows: rows.slice(0, 3),
      pantryRows: rows,
      preference: 'quick',
    });
    expect(blocked.status).toBe('connection-required');

    // Connected stream
    const streamTurn = vi.fn(async (turnInput) => {
      expect(turnInput.selection).toEqual({ slotId: CHEF_SLOT_ID });
      return {
        cancel: vi.fn(async () => undefined),
        async *[Symbol.asyncIterator]() {
          yield {
            type: 'delta',
            text: JSON.stringify({
              items: [{ productName: 'Whole Milk', amount: 2, unit: 'Carton', price: 4.25 }],
            }),
          };
          yield { type: 'completed' };
        },
      };
    });

    setRequireRuntimeOverride(async () => ({
      ok: true,
      scope: {
        signal: new AbortController().signal,
        client: { ai: { text: { streamTurn } } },
      },
    } as never));

    const parsed = await streamParseReceiptPurchases({
      receiptText: '2x Whole Milk $8.50',
      products: state.products,
      locations: state.locations,
      todayIso: FIXED_TODAY,
    });
    expect(parsed.status).toBe('completed');
    if (parsed.status === 'completed') {
      expect(parsed.drafts[0]?.matchedProductId).toBe('prod-milk');
      expect(parsed.drafts[0]?.amount).toBe(2);
    }
  });

  it('formats document OCR word boxes by block/line/x1 and runs receipt photo OCR via ocr slot', async () => {
    const sampleDoc: NimiDocumentOcr = {
      imageArtifactId: 'art-1',
      width: 1000,
      height: 1400,
      words: [
        { text: '$4.25', box: { x1: 0.7, y1: 0.2, x2: 0.9, y2: 0.25 }, blockIndex: 0, lineIndex: 1 },
        { text: 'Whole', box: { x1: 0.1, y1: 0.2, x2: 0.3, y2: 0.25 }, blockIndex: 0, lineIndex: 1 },
        { text: 'Milk', box: { x1: 0.32, y1: 0.2, x2: 0.48, y2: 0.25 }, blockIndex: 0, lineIndex: 1 },
        { text: 'GROCERY', box: { x1: 0.1, y1: 0.05, x2: 0.4, y2: 0.1 }, blockIndex: 0, lineIndex: 0 },
      ],
    };

    expect(formatDocumentOcrText(sampleDoc)).toBe('GROCERY\nWhole Milk $4.25');

    const uploadStream = vi.fn(async () => ({ artifactId: 'art-receipt-1', sizeBytes: 4, mimeType: 'image/png' }));
    const submit = vi.fn(async (spec, opts) => {
      expect(spec.type).toBe('document-ocr');
      expect(spec.imageArtifactId).toBe('art-receipt-1');
      expect(opts.selection).toEqual({ slotId: OCR_SLOT_ID });
      return { job: { jobId: 'job-ocr-1', status: 'queued' } };
    });
    const subscribe = vi.fn(async () => ({
      cancel: vi.fn(async () => undefined),
      async *[Symbol.asyncIterator]() {
        yield { eventType: 'running', job: { jobId: 'job-ocr-1', status: 'running' } };
        yield { eventType: 'completed', job: { jobId: 'job-ocr-1', status: 'completed' } };
      },
    }));
    const get = vi.fn(async () => ({
      job: { jobId: 'job-ocr-1', status: 'completed' },
      documentOcr: sampleDoc,
    }));

    setRequireRuntimeOverride(async (opts) => {
      expect(opts?.slotId).toBe(OCR_SLOT_ID);
      return {
        ok: true,
        scope: {
          signal: new AbortController().signal,
          client: {
            ai: {
              artifacts: { uploadStream },
              scenarioJobs: { submit, subscribe, get, cancel: vi.fn(async () => ({})) },
            },
          },
        },
      } as never;
    });

    const outcome = await runReceiptPhotoOcr({
      fileBytes: new Uint8Array([137, 80, 78, 71]),
      mimeType: 'image/png',
    });

    expect(outcome).toEqual({
      status: 'completed',
      text: 'GROCERY\nWhole Milk $4.25',
    });
    expect(uploadStream).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledTimes(1);
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { NimiShellElement } from '@nimiplatform/app-shell';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { createStarterGrocyState } from '../../grocy/starterData';
import type { GrocyState } from '../../grocy/types';
import {
  attachGrocyPantryProvider,
  GROCY_ADD_SHOPPING_ITEM_OP,
  GROCY_LIST_EXPIRING_STOCK_OP,
  GROCY_PANTRY_DISPLAY_NAME,
  GROCY_PANTRY_INTEGRATION_ID,
  GROCY_PANTRY_OPERATIONS,
  selectExpiringStockSnapshot,
  serveGrocyPantryScope,
} from '../pantry-provider';

const FIXED_TODAY = '2026-05-10';

describe('Grocy cross-app pantry.v1 integration provider', () => {
  it('declares strict retryPolicy: none and supportsCancel: false on both operations', () => {
    expect(GROCY_PANTRY_INTEGRATION_ID).toBe('io.github.nimiplatform.grocy.pantry.v1');
    expect(GROCY_PANTRY_DISPLAY_NAME).toBe('Grocy · Household Pantry & Stock');
    expect(GROCY_PANTRY_OPERATIONS).toHaveLength(2);

    const listOp = GROCY_PANTRY_OPERATIONS.find((o) => o.name === GROCY_LIST_EXPIRING_STOCK_OP);
    const addOp = GROCY_PANTRY_OPERATIONS.find((o) => o.name === GROCY_ADD_SHOPPING_ITEM_OP);
    expect(listOp?.effect).toBe('read');
    expect(listOp?.retryPolicy).toBe('none');
    expect(listOp?.supportsCancel).toBe(false);
    expect(addOp?.effect).toBe('write');
    expect(addOp?.retryPolicy).toBe('none');
    expect(addOp?.supportsCancel).toBe(false);
  });

  it('lists expiring items within N days plus full active stock summary', () => {
    const state = createStarterGrocyState(FIXED_TODAY);
    const snapshot = selectExpiringStockSnapshot(state, { withinDays: 3 }, FIXED_TODAY);

    expect(snapshot.asOfDate).toBe(FIXED_TODAY);
    expect(snapshot.withinDays).toBe(3);
    expect(snapshot.expiringItems.length).toBeGreaterThanOrEqual(5);
    expect(snapshot.expiringItems.some((item) => item.productName === 'Organic Baby Spinach')).toBe(true);
    expect(snapshot.activeStockSummary.totalProductsInStock).toBeGreaterThanOrEqual(12);
    expect(snapshot.activeStockSummary.activeItems.length).toBe(
      snapshot.activeStockSummary.totalProductsInStock,
    );

    const fridgeOnly = selectExpiringStockSnapshot(
      state,
      { withinDays: 3, locationName: 'Fridge', includeExpired: false },
      FIXED_TODAY,
    );
    expect(fridgeOnly.expiringItems.every((i) => i.locations.includes('Fridge'))).toBe(true);
    expect(fridgeOnly.expiringItems.every((i) => (i.daysUntilDue ?? 0) >= 0)).toBe(true);
  });

  it('registers provider, serves list_expiring_stock and add_shopping_item, and unregisters cleanly', async () => {
    const controller = new AbortController();
    let liveState: GrocyState = createStarterGrocyState(FIXED_TODAY);
    let polls = 0;

    const provider: NimiAppIntegrationProvider = {
      registerProvider: vi.fn(async (input) => {
        expect(input.integrationId).toBe(GROCY_PANTRY_INTEGRATION_ID);
        expect(input.displayName).toBe(GROCY_PANTRY_DISPLAY_NAME);
        return {
          targetRef: 'iap_grocy_pantry_1',
          integrationId: input.integrationId,
          displayName: input.displayName,
          kind: 'app',
          accountLabel: '',
          available: true,
          operations: [...input.operations],
          permittedOperations: [],
          skill: input.skill,
        };
      }),
      pollProvider: vi.fn(async () => {
        polls += 1;
        if (polls === 1) {
          return {
            calls: [
              {
                callId: 'call-list-1',
                targetRef: 'iap_grocy_pantry_1',
                operation: GROCY_LIST_EXPIRING_STOCK_OP,
                inputJson: JSON.stringify({ withinDays: 3 }),
                consumerDisplayName: 'Mealie',
                consumerRef: 'consumer-mealie',
                inputAssets: [],
                files: undefined,
              },
              {
                callId: 'call-add-1',
                targetRef: 'iap_grocy_pantry_1',
                operation: GROCY_ADD_SHOPPING_ITEM_OP,
                inputJson: JSON.stringify({
                  name: 'Garlic Bulbs',
                  amount: 2,
                  unit: 'Piece',
                  note: 'Added from Mealie recipe',
                }),
                consumerDisplayName: 'Mealie',
                consumerRef: 'consumer-mealie',
                inputAssets: [],
                files: undefined,
              },
              {
                callId: 'call-bad-1',
                targetRef: 'iap_grocy_pantry_1',
                operation: 'pantry.unknown_op',
                inputJson: '{}',
                consumerDisplayName: 'Mealie',
                consumerRef: 'consumer-mealie',
                inputAssets: [],
                files: undefined,
              },
            ],
            canceledCallIds: [],
          };
        }
        controller.abort();
        return { calls: [], canceledCallIds: [] };
      }),
      completeProvider: vi.fn(async () => ({}) as never),
      unregisterProvider: vi.fn(async () => ({}) as never),
    };

    await serveGrocyPantryScope(
      provider,
      () => liveState,
      (next) => {
        liveState = next;
      },
      controller.signal,
      { todayIso: () => FIXED_TODAY },
    );

    expect(provider.registerProvider).toHaveBeenCalledTimes(1);
    expect(provider.completeProvider).toHaveBeenCalledTimes(3);

    const listCompletion = vi.mocked(provider.completeProvider).mock.calls[0]?.[0];
    expect(listCompletion?.errorCode).toBe('');
    const listPayload = JSON.parse(listCompletion?.resultJson ?? '{}') as {
      expiringItems: unknown[];
      activeStockSummary: { totalProductsInStock: number };
    };
    expect(listPayload.expiringItems.length).toBeGreaterThanOrEqual(4);
    expect(listPayload.activeStockSummary.totalProductsInStock).toBeGreaterThan(0);

    const addCompletion = vi.mocked(provider.completeProvider).mock.calls[1]?.[0];
    expect(addCompletion?.errorCode).toBe('');
    const addPayload = JSON.parse(addCompletion?.resultJson ?? '{}') as {
      added: boolean;
      item: { name: string; amount: number; source: string; note: string };
    };
    expect(addPayload.added).toBe(true);
    expect(addPayload.item.name).toBe('Garlic Bulbs');
    expect(addPayload.item.amount).toBe(2);
    expect(addPayload.item.source).toBe('integration');
    expect(liveState.shoppingListItems.some((i) => i.name === 'Garlic Bulbs')).toBe(true);

    const badCompletion = vi.mocked(provider.completeProvider).mock.calls[2]?.[0];
    expect(badCompletion?.errorCode).toBe('GROCY_UNSUPPORTED_OPERATION');

    expect(provider.unregisterProvider).toHaveBeenCalledWith({ targetRef: 'iap_grocy_pantry_1' });
  });

  it('passively registers on nimi:scope-change and unregisters on disconnect/revoke without opening Nimi Center', async () => {
    const fakeShell = new EventTarget() as unknown as NimiShellElement & {
      scope: unknown;
      openCenter: ReturnType<typeof vi.fn>;
    };
    fakeShell.scope = null;
    fakeShell.openCenter = vi.fn();

    let state = createStarterGrocyState(FIXED_TODAY);
    const registerProvider = vi.fn(async (input) => ({
      targetRef: 'iap_live_1',
      integrationId: input.integrationId,
      displayName: input.displayName,
      kind: 'app' as const,
      accountLabel: '',
      available: true,
      operations: [...input.operations],
      permittedOperations: [],
      skill: input.skill,
    }));
    const unregisterProvider = vi.fn(async () => ({}));
    const pollResolvers: Array<(val: { calls: []; canceledCallIds: [] }) => void> = [];
    const pollProvider = vi.fn(
      () =>
        new Promise<{ calls: []; canceledCallIds: [] }>((resolve) => {
          pollResolvers.push(resolve);
        }),
    );

    const detach = attachGrocyPantryProvider({
      shell: fakeShell,
      readState: () => state,
      writeState: (next) => {
        state = next;
      },
    });

    const scopeController = new AbortController();
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope: {
            signal: scopeController.signal,
            client: {
              integration: {
                registerProvider,
                pollProvider,
                completeProvider: vi.fn(async () => ({})),
                unregisterProvider,
              },
            },
          },
          retained: false,
          reason: 'connected',
        },
      }),
    );

    await vi.waitFor(() => expect(registerProvider).toHaveBeenCalledTimes(1));
    expect(fakeShell.openCenter).not.toHaveBeenCalled();

    // Simulate transient disconnect -> provider aborts & unregisters, pantry state untouched!
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: true, reason: 'transient-disconnect' },
      }),
    );
    pollResolvers.forEach((fn) => fn({ calls: [], canceledCallIds: [] }));

    await vi.waitFor(() =>
      expect(unregisterProvider).toHaveBeenCalledWith({ targetRef: 'iap_live_1' }),
    );
    expect(state.stockEntries.length).toBeGreaterThan(0);
    expect(fakeShell.openCenter).not.toHaveBeenCalled();

    detach();
  });
});

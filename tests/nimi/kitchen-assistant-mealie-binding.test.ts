import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requireNimiRuntimeMock } = vi.hoisted(() => ({
  requireNimiRuntimeMock: vi.fn(),
}));

vi.mock('@nimiplatform/app-shell', () => ({
  isNimiConnectionRequiredResult: () => false,
  requireNimiRuntime: requireNimiRuntimeMock,
}));

import {
  MEALIE_INTEGRATION_ID,
  addImportedMealieRecipeToShoppingList,
  planImportedMealieRecipe,
} from '../../src-nimi/kitchen-assistant.js';

interface MockCatalogEntry {
  readonly targetRef: string;
  readonly integrationId: string;
  readonly permittedOperations: readonly string[];
}

function setupMockRuntime(catalog: readonly MockCatalogEntry[]) {
  const listCatalog = vi.fn().mockResolvedValue(catalog);
  const invoke = vi.fn().mockImplementation(async (input: { operation: string }) => ({
    callId: 'call-1',
    status: 'completed',
    resultJson: input.operation === 'kitchen.plan'
      ? JSON.stringify({ id: 'plan-entry-1' })
      : JSON.stringify({ name: 'Weekly Groceries' }),
    errorCode: '',
  }));
  const getCall = vi.fn();

  requireNimiRuntimeMock.mockResolvedValue({
    ok: true,
    scope: {
      signal: new AbortController().signal,
      client: {
        integration: {
          listCatalog,
          invoke,
          getCall,
        },
      },
    },
  });

  return { listCatalog, invoke, getCall };
}

describe('Mealie follow-up strict preferredTargetRef binding', () => {
  beforeEach(() => {
    requireNimiRuntimeMock.mockReset();
  });

  it('fails closed with zero integration.invoke calls when preferredTargetRef is absent and only a different Mealie instance exists', async () => {
    const { invoke } = setupMockRuntime([
      {
        targetRef: 'target:mealie-other',
        integrationId: MEALIE_INTEGRATION_ID,
        permittedOperations: ['kitchen.import', 'kitchen.plan', 'kitchen.shop'],
      },
    ]);

    const planResult = await planImportedMealieRecipe('recipe-1', '2026-12-20', 'target:mealie-origin');
    expect(planResult).toEqual({
      ok: false,
      message: 'The original Mealie instance where this recipe was imported is no longer connected or permitted for kitchen.plan in Nimi Home.',
    });

    const shopResult = await addImportedMealieRecipeToShoppingList('recipe-1', 'list-1', 'target:mealie-origin');
    expect(shopResult).toEqual({
      ok: false,
      message: 'The original Mealie instance where this recipe was imported is no longer connected or permitted for kitchen.shop in Nimi Home.',
    });

    expect(invoke).not.toHaveBeenCalled();
  });

  it('fails closed with zero integration.invoke calls when preferredTargetRef lacks permission even if another Mealie instance is permitted', async () => {
    const { invoke } = setupMockRuntime([
      {
        targetRef: 'target:mealie-origin',
        integrationId: MEALIE_INTEGRATION_ID,
        permittedOperations: ['kitchen.import'],
      },
      {
        targetRef: 'target:mealie-other',
        integrationId: MEALIE_INTEGRATION_ID,
        permittedOperations: ['kitchen.import', 'kitchen.plan', 'kitchen.shop'],
      },
    ]);

    const planResult = await planImportedMealieRecipe('recipe-1', '2026-12-20', 'target:mealie-origin');
    expect(planResult.ok).toBe(false);

    const shopResult = await addImportedMealieRecipeToShoppingList('recipe-1', 'list-1', 'target:mealie-origin');
    expect(shopResult.ok).toBe(false);

    expect(invoke).not.toHaveBeenCalled();
  });

  it('fails closed when an explicit preferredTargetRef is blank instead of falling back', async () => {
    const { invoke } = setupMockRuntime([
      {
        targetRef: 'target:mealie-other',
        integrationId: MEALIE_INTEGRATION_ID,
        permittedOperations: ['kitchen.plan', 'kitchen.shop'],
      },
    ]);

    const planResult = await planImportedMealieRecipe('recipe-1', '2026-12-20', '   ');
    expect(planResult.ok).toBe(false);

    const shopResult = await addImportedMealieRecipeToShoppingList('recipe-1', 'list-1', '');
    expect(shopResult.ok).toBe(false);

    expect(invoke).not.toHaveBeenCalled();
  });

  it('targets the exact preferredTargetRef when present and permitted alongside another Mealie instance', async () => {
    const { invoke } = setupMockRuntime([
      {
        targetRef: 'target:mealie-first',
        integrationId: MEALIE_INTEGRATION_ID,
        permittedOperations: ['kitchen.plan', 'kitchen.shop'],
      },
      {
        targetRef: 'target:mealie-origin',
        integrationId: MEALIE_INTEGRATION_ID,
        permittedOperations: ['kitchen.plan', 'kitchen.shop'],
      },
    ]);

    const planResult = await planImportedMealieRecipe('recipe-1', '2026-12-20', 'target:mealie-origin');
    expect(planResult).toEqual({ ok: true, planEntryId: 'plan-entry-1' });

    const shopResult = await addImportedMealieRecipeToShoppingList('recipe-1', 'list-1', 'target:mealie-origin');
    expect(shopResult).toEqual({ ok: true, listName: 'Weekly Groceries' });

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenNthCalledWith(1, {
      targetRef: 'target:mealie-origin',
      operation: 'kitchen.plan',
      inputJson: JSON.stringify({ recipeId: 'recipe-1', date: '2026-12-20' }),
    });
    expect(invoke).toHaveBeenNthCalledWith(2, {
      targetRef: 'target:mealie-origin',
      operation: 'kitchen.shop',
      inputJson: JSON.stringify({ recipeId: 'recipe-1', listId: 'list-1' }),
    });
  });

  it('resolves an available permitted Mealie instance when preferredTargetRef is omitted', async () => {
    const { invoke } = setupMockRuntime([
      {
        targetRef: 'target:mealie-default',
        integrationId: MEALIE_INTEGRATION_ID,
        permittedOperations: ['kitchen.plan', 'kitchen.shop'],
      },
    ]);

    const planResult = await planImportedMealieRecipe('recipe-1', '2026-12-20');
    expect(planResult).toEqual({ ok: true, planEntryId: 'plan-entry-1' });

    const shopResult = await addImportedMealieRecipeToShoppingList('recipe-1', 'list-1');
    expect(shopResult).toEqual({ ok: true, listName: 'Weekly Groceries' });

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenNthCalledWith(1, expect.objectContaining({ targetRef: 'target:mealie-default', operation: 'kitchen.plan' }));
    expect(invoke).toHaveBeenNthCalledWith(2, expect.objectContaining({ targetRef: 'target:mealie-default', operation: 'kitchen.shop' }));
  });
});

import { describe, expect, it } from 'vitest';
import { createStarterGrocyState } from '../starterData';
import {
  addOverdueExpiredToShoppingList,
  addShoppingListItem,
  classifyDueStatus,
  computeStockOverview,
  computeStockSummary,
  consumeStock,
  NEVER_OVERDUE_DATE,
  openStock,
  parseGrocyDateShorthand,
  purchaseCheckedShoppingItems,
  purchaseStock,
  syncBelowMinStockToShoppingList,
  trackBatteryCharge,
  trackChoreExecution,
  transferStock,
} from '../stockMath';

const FIXED_TODAY = '2026-05-10';

describe('Grocy stock, expiry & shopping math', () => {
  it('parses Grocy date shorthands accurately', () => {
    expect(parseGrocyDateShorthand('x', FIXED_TODAY)).toBe(NEVER_OVERDUE_DATE);
    expect(parseGrocyDateShorthand('+7d', FIXED_TODAY)).toBe('2026-05-17');
    expect(parseGrocyDateShorthand('-2d', FIXED_TODAY)).toBe('2026-05-08');
    expect(parseGrocyDateShorthand('+1m', FIXED_TODAY)).toBe('2026-06-10');
    expect(parseGrocyDateShorthand('+1y', FIXED_TODAY)).toBe('2027-05-10');
    expect(parseGrocyDateShorthand('202607e', FIXED_TODAY)).toBe('2026-07-31');
    expect(parseGrocyDateShorthand('20260417', FIXED_TODAY)).toBe('2026-04-17');
    expect(parseGrocyDateShorthand('0520', FIXED_TODAY)).toBe('2026-05-20');
    expect(parseGrocyDateShorthand('0401', FIXED_TODAY)).toBe('2027-04-01');
    expect(parseGrocyDateShorthand('not-a-date', FIXED_TODAY)).toBeNull();
  });

  it('distinguishes expired (expiration) vs overdue (best_before) vs due-soon vs fresh', () => {
    expect(classifyDueStatus('2026-05-09', 'expiration', 5, FIXED_TODAY)).toBe('expired');
    expect(classifyDueStatus('2026-05-09', 'best_before', 5, FIXED_TODAY)).toBe('overdue');
    expect(classifyDueStatus('2026-05-12', 'expiration', 5, FIXED_TODAY)).toBe('due-soon');
    expect(classifyDueStatus('2026-05-25', 'best_before', 5, FIXED_TODAY)).toBe('fresh');
    expect(classifyDueStatus(NEVER_OVERDUE_DATE, 'best_before', 5, FIXED_TODAY)).toBe('never');
  });

  it('ships rich starter household pantry with 1–3 day expiring, overdue, expired, and below-min items', () => {
    const state = createStarterGrocyState(FIXED_TODAY);
    const rows = computeStockOverview(state, FIXED_TODAY);
    const summary = computeStockSummary(rows);

    expect(summary.expiredCount).toBeGreaterThanOrEqual(1);
    expect(summary.overdueCount).toBeGreaterThanOrEqual(1);
    expect(summary.dueSoonCount).toBeGreaterThanOrEqual(4);
    expect(summary.belowMinStockCount).toBeGreaterThanOrEqual(3);

    const soon1to3 = rows.filter(
      (r) => r.daysUntilDue !== null && r.daysUntilDue >= 1 && r.daysUntilDue <= 3,
    );
    expect(soon1to3.length).toBeGreaterThanOrEqual(4);
  });

  it('consumes stock using Grocy FEFO rule (opened first, then earliest best-before) and auto-adds below min stock', () => {
    let state = createStarterGrocyState(FIXED_TODAY);
    // Purchase a newer batch of Whole Milk (due +12d) so there are 2 batches:
    // existing opened carton (due +3d) and new unopened carton (due +12d).
    state = purchaseStock(
      state,
      {
        productId: 'prod-milk',
        amount: 2,
        bestBeforeDate: '+12d',
        locationId: 'loc-fridge',
        price: 4.5,
        store: 'Market',
      },
      FIXED_TODAY,
    );

    const beforeRows = computeStockOverview(state, FIXED_TODAY);
    const milkBefore = beforeRows.find((r) => r.product.id === 'prod-milk')!;
    expect(milkBefore.totalAmount).toBe(3);
    expect(milkBefore.openedAmount).toBe(1);

    // Clear milk from shopping list first to test auto-add when falling below min stock (2)
    state = {
      ...state,
      shoppingListItems: state.shoppingListItems.filter((i) => i.productId !== 'prod-milk'),
    };

    // Consume 2 cartons -> should consume the 1 opened carton (+3d) first, then 1 from the +12d batch, leaving 1 (< minStock 2)
    state = consumeStock(state, { productId: 'prod-milk', amount: 2 }, FIXED_TODAY);

    const afterRows = computeStockOverview(state, FIXED_TODAY);
    const milkAfter = afterRows.find((r) => r.product.id === 'prod-milk')!;
    expect(milkAfter.totalAmount).toBe(1);
    expect(milkAfter.openedAmount).toBe(0);
    expect(milkAfter.nextDueDate).toBe('2026-05-22');
    expect(milkAfter.isBelowMinStock).toBe(true);

    // Auto-added to shopping list with needed shortfall (1 carton)
    const milkShopItem = state.shoppingListItems.find(
      (i) => i.productId === 'prod-milk' && !i.done,
    );
    expect(milkShopItem).toBeDefined();
    expect(milkShopItem?.amount).toBe(1);
    expect(milkShopItem?.source).toBe('auto-min-stock');
  });

  it('splits batches cleanly on partial open and partial transfer between Fridge and Freezer', () => {
    let state = createStarterGrocyState(FIXED_TODAY);
    // Salmon has 2 unopened pieces in Fridge
    state = openStock(state, { productId: 'prod-salmon', amount: 1 }, FIXED_TODAY);
    const afterOpen = computeStockOverview(state, FIXED_TODAY).find(
      (r) => r.product.id === 'prod-salmon',
    )!;
    expect(afterOpen.totalAmount).toBe(2);
    expect(afterOpen.openedAmount).toBe(1);
    expect(afterOpen.unopenedAmount).toBe(1);

    // Transfer 1 piece from Fridge to Freezer
    state = transferStock(
      state,
      {
        productId: 'prod-salmon',
        fromLocationId: 'loc-fridge',
        toLocationId: 'loc-freezer',
        amount: 1,
      },
      FIXED_TODAY,
    );
    const afterTransfer = computeStockOverview(state, FIXED_TODAY).find(
      (r) => r.product.id === 'prod-salmon',
    )!;
    expect(afterTransfer.totalAmount).toBe(2);
    expect(afterTransfer.locationsInStock).toContain('Fridge');
    expect(afterTransfer.locationsInStock).toContain('Freezer');
  });

  it('syncs below-min-stock, overdue/expired, and purchases checked shopping items into stock', () => {
    let state = createStarterGrocyState(FIXED_TODAY);
    state = { ...state, shoppingListItems: [] };

    const minSync = syncBelowMinStockToShoppingList(state, FIXED_TODAY);
    expect(minSync.addedCount).toBeGreaterThanOrEqual(3);
    state = minSync.state;

    const overdueSync = addOverdueExpiredToShoppingList(state, FIXED_TODAY);
    expect(overdueSync.addedCount).toBeGreaterThanOrEqual(2);
    state = overdueSync.state;

    // Add a free-text item and mark Olive Oil + free-text item done
    const added = addShoppingListItem(state, {
      name: 'Fresh Basil',
      amount: 2,
      unit: 'Bunch',
    });
    state = {
      ...added.state,
      shoppingListItems: added.state.shoppingListItems.map((i) =>
        i.productId === 'prod-olive-oil' || i.name === 'Fresh Basil'
          ? { ...i, done: true }
          : i,
      ),
    };

    const purchased = purchaseCheckedShoppingItems(state, 'list-weekly', FIXED_TODAY);
    expect(purchased.purchasedCount).toBe(2);
    const rows = computeStockOverview(purchased.state, FIXED_TODAY);
    expect(rows.find((r) => r.product.id === 'prod-olive-oil')?.totalAmount).toBe(1);
    expect(rows.find((r) => r.product.name === 'Fresh Basil')?.totalAmount).toBe(2);
  });

  it('tracks chore executions and battery charge cycles cleanly', () => {
    let state = createStarterGrocyState(FIXED_TODAY);
    state = trackChoreExecution(state, 'chore-espresso', FIXED_TODAY);
    const espresso = state.chores.find((c) => c.id === 'chore-espresso')!;
    expect(espresso.lastTrackedAt).toBe(FIXED_TODAY);
    expect(espresso.nextEstimatedExecution).toBe('2026-06-10');

    state = trackBatteryCharge(state, 'bat-thermometer', FIXED_TODAY);
    const therm = state.batteries.find((b) => b.id === 'bat-thermometer')!;
    expect(therm.lastChargedAt).toBe(FIXED_TODAY);
    expect(therm.nextPlannedCharge).toBe('2026-07-09');
  });
});

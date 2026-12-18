import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiKitchenDrawer, type AiKitchenTab } from './components/AiKitchenDrawer';
import { ChoresBatteriesView } from './components/ChoresBatteriesView';
import { MasterDataView } from './components/MasterDataView';
import { ShoppingListView } from './components/ShoppingListView';
import { StockOperationsView, type OperationMode } from './components/StockOperationsView';
import { StockOverviewView } from './components/StockOverviewView';
import { TopNav, type GrocyTab } from './components/TopNav';
import {
  addBattery,
  addChore,
  addLocation,
  addOverdueExpiredToShoppingList,
  addShoppingListItem,
  classifyScheduleStatus,
  computeStockOverview,
  computeStockSummary,
  consumeStock,
  createId,
  deleteProduct,
  getTodayIso,
  openStock,
  purchaseCheckedShoppingItems,
  purchaseStock,
  syncBelowMinStockToShoppingList,
  trackBatteryCharge,
  trackChoreExecution,
  transferStock,
  upsertProduct,
} from './grocy/stockMath';
import {
  loadGrocyState,
  resetGrocyState,
  saveGrocyState,
  subscribeGrocyState,
} from './grocy/storage';
import type { GrocyState, Product } from './grocy/types';
import type { ParsedPurchaseDraft } from './nimi/chef';
import { attachGrocyPantryProvider } from './nimi/pantry-provider';
import { startPassiveNimiLifecycleObserver } from './nimi/runtime';

export function App() {
  const [state, setState] = useState<GrocyState>(() => loadGrocyState());
  const stateRef = useRef<GrocyState>(state);
  stateRef.current = state;

  const [activeTab, setActiveTab] = useState<GrocyTab>('stock');
  const [opsMode, setOpsMode] = useState<OperationMode>('purchase');
  const [opsProductId, setOpsProductId] = useState<string | undefined>(undefined);

  const [aiOpen, setAiOpen] = useState(false);
  const [aiTab, setAiTab] = useState<AiKitchenTab>('rescue');

  const commitState = useCallback((updater: (prev: GrocyState) => GrocyState) => {
    setState((prev) => {
      const next = updater(prev);
      stateRef.current = next;
      saveGrocyState(next);
      return next;
    });
  }, []);

  // Subscribe to external localStorage/integration state mutations (e.g. pantry.add_shopping_item)
  useEffect(() => {
    return subscribeGrocyState((next) => {
      if (next !== stateRef.current) {
        stateRef.current = next;
        setState(next);
      }
    });
  }, []);

  // Passive Nimi lifecycle observer & cross-app pantry.v1 integration provider.
  // Never opens Nimi Center automatically and never clears local pantry stock on disconnect.
  useEffect(() => {
    const detachLifecycle = startPassiveNimiLifecycleObserver();
    const detachProvider = attachGrocyPantryProvider({
      readState: () => stateRef.current,
      writeState: (next) => {
        stateRef.current = next;
        saveGrocyState(next);
        setState(next);
      },
    });
    return () => {
      detachProvider();
      detachLifecycle();
    };
  }, []);

  // Sync light/dark theme class with preference and system color-scheme (`surface_tone: auto`)
  useEffect(() => {
    const applyTheme = () => {
      const pref = state.settings.themePreference;
      const prefersDark =
        typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark = pref === 'dark' || (pref === 'auto' && prefersDark);
      document.documentElement.classList.toggle('dark', isDark);
    };

    applyTheme();
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', applyTheme);
    return () => mq.removeEventListener?.('change', applyTheme);
  }, [state.settings.themePreference]);

  const todayIso = getTodayIso();
  const rows = useMemo(() => computeStockOverview(state, todayIso), [state, todayIso]);
  const summary = useMemo(() => computeStockSummary(rows), [rows]);

  const shoppingRemainingCount = useMemo(
    () => state.shoppingListItems.filter((item) => !item.done).length,
    [state.shoppingListItems],
  );

  const urgentMaintenanceCount = useMemo(() => {
    const urgentChores = state.chores.filter((c) => {
      const s = classifyScheduleStatus(c.nextEstimatedExecution, state.settings.choreDueSoonDays, todayIso);
      return s === 'overdue' || s === 'due-today';
    }).length;
    const urgentBatteries = state.batteries.filter((b) => {
      const s = classifyScheduleStatus(b.nextPlannedCharge, state.settings.batteryDueSoonDays, todayIso);
      return s === 'overdue' || s === 'due-today';
    }).length;
    return urgentChores + urgentBatteries;
  }, [state.chores, state.batteries, state.settings.choreDueSoonDays, state.settings.batteryDueSoonDays, todayIso]);

  const handleCycleTheme = () => {
    commitState((prev) => {
      const order: Array<GrocyState['settings']['themePreference']> = ['auto', 'light', 'dark'];
      const nextPref = order[(order.indexOf(prev.settings.themePreference) + 1) % order.length]!;
      return {
        ...prev,
        settings: { ...prev.settings, themePreference: nextPref },
      };
    });
  };

  const handleApplyReceiptDrafts = (drafts: readonly ParsedPurchaseDraft[]) => {
    commitState((prev) => {
      let current = prev;
      const defaultGroupId = current.productGroups[0]?.id ?? 'grp-pantry';

      for (const draft of drafts) {
        let productId = draft.matchedProductId;
        if (!productId || !current.products.some((p) => p.id === productId)) {
          const existing = current.products.find(
            (p) => p.name.toLowerCase() === draft.productName.toLowerCase(),
          );
          if (existing) {
            productId = existing.id;
          } else {
            const created: Product = {
              id: createId('prod'),
              name: draft.productName,
              description: '',
              productGroupId: defaultGroupId,
              defaultLocationId: draft.locationId || current.locations[0]?.id || 'loc-pantry',
              unit: draft.unit || 'Piece',
              minStockAmount: 0,
              defaultBestBeforeDays: 14,
              dueType: 'best_before',
              caloriesPerUnit: 0,
              lastUnitPrice: draft.price,
              barcode: '',
              treatOpenedAsOutOfStock: false,
            };
            current = { ...current, products: [...current.products, created] };
            productId = created.id;
          }
        }

        current = purchaseStock(
          current,
          {
            productId,
            amount: draft.amount,
            bestBeforeDate: draft.bestBeforeDate,
            locationId: draft.locationId,
            price: draft.price,
            store: draft.store,
            note: draft.note || 'Imported via AI Kitchen Receipt Parser',
          },
          todayIso,
        );
      }

      return current;
    });
  };

  return (
    <div className="min-h-screen bg-[var(--grocy-canvas)] text-[var(--grocy-text)]">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        urgentStockCount={summary.expiredCount + summary.overdueCount + summary.dueSoonCount}
        shoppingRemainingCount={shoppingRemainingCount}
        urgentMaintenanceCount={urgentMaintenanceCount}
        themePreference={state.settings.themePreference}
        onCycleTheme={handleCycleTheme}
        onOpenAiKitchen={() => setAiOpen(true)}
      />

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        {activeTab === 'stock' && (
          <StockOverviewView
            state={state}
            rows={rows}
            summary={summary}
            onQuickConsume={(productId, spoiled = false) =>
              commitState((prev) => consumeStock(prev, { productId, amount: 1, spoiled }, todayIso))
            }
            onQuickOpen={(productId) =>
              commitState((prev) => openStock(prev, { productId, amount: 1 }, todayIso))
            }
            onQuickPurchase={(productId) => {
              setOpsProductId(productId);
              setOpsMode('purchase');
              setActiveTab('operations');
            }}
            onQuickTransfer={(productId) => {
              setOpsProductId(productId);
              setOpsMode('transfer');
              setActiveTab('operations');
            }}
            onQuickAddToShopping={(productId) => {
              const product = state.products.find((p) => p.id === productId);
              if (!product) return;
              commitState((prev) =>
                addShoppingListItem(prev, {
                  productId: product.id,
                  name: product.name,
                  amount: 1,
                  unit: product.unit,
                  source: 'manual',
                }).state,
              );
            }}
            onOpenRescueMeals={() => {
              setAiTab('rescue');
              setAiOpen(true);
            }}
          />
        )}

        {activeTab === 'operations' && (
          <StockOperationsView
            state={state}
            rows={rows}
            initialMode={opsMode}
            initialProductId={opsProductId}
            onPurchase={(input) =>
              commitState((prev) => purchaseStock(prev, input, todayIso))
            }
            onConsume={(input) =>
              commitState((prev) => consumeStock(prev, input, todayIso))
            }
            onTransfer={(input) =>
              commitState((prev) => transferStock(prev, input, todayIso))
            }
          />
        )}

        {activeTab === 'shopping' && (
          <ShoppingListView
            state={state}
            summary={summary}
            onToggleAutoAddBelowMin={(enabled) =>
              commitState((prev) => {
                const updated: GrocyState = {
                  ...prev,
                  settings: { ...prev.settings, autoAddBelowMinStock: enabled },
                };
                return enabled ? syncBelowMinStockToShoppingList(updated, todayIso).state : updated;
              })
            }
            onAddBelowMinStock={(listId) =>
              commitState((prev) => syncBelowMinStockToShoppingList(prev, todayIso, listId).state)
            }
            onAddOverdueExpired={(listId) =>
              commitState((prev) => addOverdueExpiredToShoppingList(prev, todayIso, listId).state)
            }
            onPurchaseCheckedToStock={(listId) =>
              commitState((prev) => purchaseCheckedShoppingItems(prev, listId, todayIso).state)
            }
            onClearDone={(listId) =>
              commitState((prev) => ({
                ...prev,
                shoppingListItems: prev.shoppingListItems.filter(
                  (item) => !(item.listId === listId && item.done),
                ),
              }))
            }
            onAddItem={(input) =>
              commitState((prev) =>
                addShoppingListItem(prev, {
                  listId: input.listId,
                  name: input.name,
                  amount: input.amount,
                  unit: input.unit,
                  note: input.note,
                  source: 'manual',
                }).state,
              )
            }
            onToggleItemDone={(itemId) =>
              commitState((prev) => ({
                ...prev,
                shoppingListItems: prev.shoppingListItems.map((item) =>
                  item.id === itemId ? { ...item, done: !item.done } : item,
                ),
              }))
            }
            onAdjustItemAmount={(itemId, delta) =>
              commitState((prev) => ({
                ...prev,
                shoppingListItems: prev.shoppingListItems
                  .map((item) =>
                    item.id === itemId
                      ? { ...item, amount: Math.max(0, Math.round((item.amount + delta) * 100) / 100) }
                      : item,
                  )
                  .filter((item) => item.amount > 0),
              }))
            }
            onDeleteItem={(itemId) =>
              commitState((prev) => ({
                ...prev,
                shoppingListItems: prev.shoppingListItems.filter((item) => item.id !== itemId),
              }))
            }
          />
        )}

        {activeTab === 'chores' && (
          <ChoresBatteriesView
            state={state}
            onTrackChore={(choreId) =>
              commitState((prev) => trackChoreExecution(prev, choreId, todayIso))
            }
            onAddChore={(chore) => commitState((prev) => addChore(prev, chore))}
            onDeleteChore={(choreId) =>
              commitState((prev) => ({
                ...prev,
                chores: prev.chores.filter((c) => c.id !== choreId),
              }))
            }
            onTrackBattery={(batteryId) =>
              commitState((prev) => trackBatteryCharge(prev, batteryId, todayIso))
            }
            onAddBattery={(battery) => commitState((prev) => addBattery(prev, battery))}
            onDeleteBattery={(batteryId) =>
              commitState((prev) => ({
                ...prev,
                batteries: prev.batteries.filter((b) => b.id !== batteryId),
              }))
            }
          />
        )}

        {activeTab === 'master' && (
          <MasterDataView
            state={state}
            onSaveProduct={(product) => commitState((prev) => upsertProduct(prev, product))}
            onDeleteProduct={(productId) => commitState((prev) => deleteProduct(prev, productId))}
            onAddLocation={(location) => commitState((prev) => addLocation(prev, location))}
            onImportBackup={(restored) => commitState(() => restored)}
            onResetDemo={() => {
              const fresh = resetGrocyState();
              stateRef.current = fresh;
              setState(fresh);
            }}
          />
        )}
      </main>

      <AiKitchenDrawer
        open={aiOpen}
        tab={aiTab}
        onChangeTab={setAiTab}
        onClose={() => setAiOpen(false)}
        state={state}
        rows={rows}
        onAddMissingToShopping={(items) =>
          commitState((prev) => {
            let current = prev;
            for (const item of items) {
              current = addShoppingListItem(current, {
                name: item.name,
                amount: item.amount,
                unit: item.unit,
                note: item.note ?? 'Added by AI Kitchen',
                source: 'ai-restock',
              }).state;
            }
            return current;
          })
        }
        onApplyReceiptDrafts={handleApplyReceiptDrafts}
      />
    </div>
  );
}

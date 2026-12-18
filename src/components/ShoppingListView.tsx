import {
  Check,
  CheckCheck,
  Minus,
  PackageCheck,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { QUANTITY_UNITS } from '../grocy/starterData';
import type { GrocyState, StockSummaryMetrics } from '../grocy/types';

export interface ShoppingListViewProps {
  readonly state: GrocyState;
  readonly summary: StockSummaryMetrics;
  readonly onToggleAutoAddBelowMin: (enabled: boolean) => void;
  readonly onAddBelowMinStock: (listId: string) => void;
  readonly onAddOverdueExpired: (listId: string) => void;
  readonly onPurchaseCheckedToStock: (listId: string) => void;
  readonly onClearDone: (listId: string) => void;
  readonly onAddItem: (input: {
    readonly listId: string;
    readonly name: string;
    readonly amount: number;
    readonly unit: string;
    readonly note: string;
  }) => void;
  readonly onToggleItemDone: (itemId: string) => void;
  readonly onAdjustItemAmount: (itemId: string, delta: number) => void;
  readonly onDeleteItem: (itemId: string) => void;
}

export function ShoppingListView({
  state,
  summary,
  onToggleAutoAddBelowMin,
  onAddBelowMinStock,
  onAddOverdueExpired,
  onPurchaseCheckedToStock,
  onClearDone,
  onAddItem,
  onToggleItemDone,
  onAdjustItemAmount,
  onDeleteItem,
}: ShoppingListViewProps) {
  const [selectedListId, setSelectedListId] = useState(
    state.shoppingLists[0]?.id ?? 'list-weekly',
  );
  const [itemName, setItemName] = useState('');
  const [itemAmount, setItemAmount] = useState('1');
  const [itemUnit, setItemUnit] = useState<string>('Piece');
  const [itemNote, setItemNote] = useState('');
  const [showFilter, setShowFilter] = useState<'all' | 'remaining' | 'done'>('all');

  const itemsInList = useMemo(
    () => state.shoppingListItems.filter((item) => item.listId === selectedListId),
    [state.shoppingListItems, selectedListId],
  );

  const visibleItems = useMemo(() => {
    return itemsInList
      .filter((item) => {
        if (showFilter === 'remaining') return !item.done;
        if (showFilter === 'done') return item.done;
        return true;
      })
      .sort((a, b) => Number(a.done) - Number(b.done));
  }, [itemsInList, showFilter]);

  const doneCount = itemsInList.filter((i) => i.done).length;
  const remainingCount = itemsInList.length - doneCount;

  const handleAddSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = itemName.trim();
    if (!cleaned) return;
    const numericAmount = Number.parseFloat(itemAmount);
    onAddItem({
      listId: selectedListId,
      name: cleaned,
      amount: Number.isFinite(numericAmount) && numericAmount > 0 ? numericAmount : 1,
      unit: itemUnit,
      note: itemNote.trim(),
    });
    setItemName('');
    setItemAmount('1');
    setItemNote('');
  };

  const sourceBadge = (source: string) => {
    if (source === 'auto-min-stock') {
      return (
        <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[11px] font-medium text-blue-800 dark:bg-blue-900/50 dark:text-blue-200">
          Min. stock
        </span>
      );
    }
    if (source === 'overdue-restock') {
      return (
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
          Expired/Overdue
        </span>
      );
    }
    if (source === 'ai-restock') {
      return (
        <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[11px] font-medium text-purple-800 dark:bg-purple-900/50 dark:text-purple-200">
          AI Kitchen
        </span>
      );
    }
    if (source === 'integration') {
      return (
        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">
          Partner App
        </span>
      );
    }
    return null;
  };

  return (
    <section data-testid="grocy-shopping-view" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Shopping list</h1>
          <p className="text-sm text-[var(--grocy-muted)]">
            {remainingCount} to buy · {doneCount} checked
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select shopping list"
            value={selectedListId}
            onChange={(e) => setSelectedListId(e.target.value)}
            className="rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-3 py-1.5 text-sm font-medium"
          >
            {state.shoppingLists.map((list) => {
              const count = state.shoppingListItems.filter((i) => i.listId === list.id && !i.done).length;
              return (
                <option key={list.id} value={list.id}>
                  {list.name} ({count})
                </option>
              );
            })}
          </select>

          <button
            type="button"
            data-testid="grocy-shopping-add-below-min"
            onClick={() => onAddBelowMinStock(selectedListId)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-3 py-1.5 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/10"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add below min. stock ({summary.belowMinStockCount})</span>
          </button>

          <button
            type="button"
            data-testid="grocy-shopping-add-overdue"
            onClick={() => onAddOverdueExpired(selectedListId)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-3 py-1.5 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/10"
          >
            <span>Add expired / overdue</span>
          </button>
        </div>
      </div>

      {/* Below min-stock ribbon + Auto-add toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-4 py-3">
        <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
          <input
            type="checkbox"
            data-testid="grocy-shopping-auto-min-toggle"
            checked={state.settings.autoAddBelowMinStock}
            onChange={(e) => onToggleAutoAddBelowMin(e.target.checked)}
            className="h-4 w-4 rounded border-[var(--grocy-border)]"
          />
          <span>
            Auto-add products to shopping list when stock drops below min. stock amount
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="grocy-shopping-purchase-done"
            disabled={doneCount === 0}
            onClick={() => onPurchaseCheckedToStock(selectedListId)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <PackageCheck className="h-4 w-4" aria-hidden="true" />
            <span>Purchase checked → Stock ({doneCount})</span>
          </button>

          <button
            type="button"
            disabled={doneCount === 0}
            onClick={() => onClearDone(selectedListId)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/40 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 dark:text-red-300 dark:hover:bg-red-950/50"
          >
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
            <span>Clear done</span>
          </button>
        </div>
      </div>

      {/* Quick Add Form */}
      <form
        onSubmit={handleAddSubmit}
        className="grid grid-cols-1 gap-2.5 rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-surface)] p-3.5 sm:grid-cols-12"
      >
        <div className="sm:col-span-4">
          <input
            type="text"
            list="grocy-product-suggestions"
            data-testid="grocy-shopping-add-name"
            value={itemName}
            onChange={(e) => {
              const nextVal = e.target.value;
              setItemName(nextVal);
              const matched = state.products.find(
                (p) => p.name.toLowerCase() === nextVal.trim().toLowerCase(),
              );
              if (matched) setItemUnit(matched.unit);
            }}
            placeholder="Add product or free-text item..."
            aria-label="Shopping item name"
            className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-2 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
          />
          <datalist id="grocy-product-suggestions">
            {state.products.map((p) => (
              <option key={p.id} value={p.name} />
            ))}
          </datalist>
        </div>

        <div className="sm:col-span-2">
          <input
            type="number"
            step="any"
            min="0.01"
            data-testid="grocy-shopping-add-amount"
            value={itemAmount}
            onChange={(e) => setItemAmount(e.target.value)}
            aria-label="Amount"
            className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-2 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
          />
        </div>

        <div className="sm:col-span-2">
          <select
            data-testid="grocy-shopping-add-unit"
            aria-label="Unit"
            value={itemUnit}
            onChange={(e) => setItemUnit(e.target.value)}
            className="w-full rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-2.5 py-2 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
          >
            {QUANTITY_UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {unit}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <input
            type="text"
            data-testid="grocy-shopping-add-note"
            value={itemNote}
            onChange={(e) => setItemNote(e.target.value)}
            placeholder="Note (optional)"
            aria-label="Note"
            className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-2 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
          />
        </div>

        <div className="sm:col-span-2">
          <button
            type="submit"
            data-testid="grocy-shopping-add-submit"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--grocy-brand)] px-3 py-2 text-sm font-semibold text-white hover:bg-[var(--grocy-brand-hover)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>
      </form>

      {/* Filter Pills + List */}
      <div className="rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-surface)]">
        <div className="flex items-center justify-between border-b border-[var(--grocy-border)] px-4 py-2.5">
          <div className="inline-flex gap-1 text-xs font-medium">
            {(['all', 'remaining', 'done'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setShowFilter(tab)}
                className={`rounded-md px-2.5 py-1 capitalize ${
                  showFilter === tab
                    ? 'bg-[var(--grocy-brand)] text-white'
                    : 'text-[var(--grocy-muted)] hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
          <span className="text-xs text-[var(--grocy-muted)]">
            {visibleItems.length} shown
          </span>
        </div>

        {visibleItems.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-[var(--grocy-muted)]">
            No items on this shopping list view.
          </div>
        ) : (
          <ul className="divide-y divide-[var(--grocy-border)]">
            {visibleItems.map((item) => (
              <li
                key={item.id}
                data-testid={`grocy-shopping-item-${item.id}`}
                className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${
                  item.done ? 'opacity-60' : ''
                }`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={item.done}
                    aria-label={`Mark ${item.name} as ${item.done ? 'not done' : 'done'}`}
                    data-testid={`grocy-shopping-check-${item.id}`}
                    onClick={() => onToggleItemDone(item.id)}
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                      item.done
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-[var(--grocy-border)] hover:border-[var(--grocy-brand)]'
                    }`}
                  >
                    {item.done && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                  </button>

                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`font-medium ${item.done ? 'line-through' : ''}`}>
                        {item.name}
                      </span>
                      {sourceBadge(item.source)}
                    </div>
                    {item.note && (
                      <p className="mt-0.5 text-xs text-[var(--grocy-muted)]">{item.note}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center rounded-lg border border-[var(--grocy-border)]">
                    <button
                      type="button"
                      aria-label={`Decrease amount of ${item.name}`}
                      onClick={() => onAdjustItemAmount(item.id, -1)}
                      className="px-2 py-1 text-[var(--grocy-muted)] hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <span className="min-w-16 px-2 text-center text-xs font-semibold">
                      {item.amount} {item.unit}
                    </span>
                    <button
                      type="button"
                      aria-label={`Increase amount of ${item.name}`}
                      onClick={() => onAdjustItemAmount(item.id, 1)}
                      className="px-2 py-1 text-[var(--grocy-muted)] hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <button
                    type="button"
                    aria-label={`Remove ${item.name}`}
                    onClick={() => onDeleteItem(item.id)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--grocy-muted)] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

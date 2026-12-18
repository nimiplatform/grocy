import {
  AlertTriangle,
  ArrowRightLeft,
  Clock,
  FilterX,
  History,
  Minus,
  PackageOpen,
  Plus,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  formatRelativeDueLabel,
  NEVER_OVERDUE_DATE,
} from '../grocy/stockMath';
import type {
  GrocyState,
  StockOverviewRow,
  StockSummaryMetrics,
} from '../grocy/types';

export type StockStatusFilter =
  | 'all'
  | 'expired'
  | 'overdue'
  | 'due-soon'
  | 'below-min'
  | 'in-stock';

export interface StockOverviewViewProps {
  readonly state: GrocyState;
  readonly rows: readonly StockOverviewRow[];
  readonly summary: StockSummaryMetrics;
  readonly onQuickConsume: (productId: string, spoiled?: boolean) => void;
  readonly onQuickOpen: (productId: string) => void;
  readonly onQuickPurchase: (productId: string) => void;
  readonly onQuickTransfer: (productId: string) => void;
  readonly onQuickAddToShopping: (productId: string) => void;
  readonly onOpenRescueMeals: () => void;
}

export function StockOverviewView({
  state,
  rows,
  summary,
  onQuickConsume,
  onQuickOpen,
  onQuickPurchase,
  onQuickTransfer,
  onQuickAddToShopping,
  onOpenRescueMeals,
}: StockOverviewViewProps) {
  const [search, setSearch] = useState('');
  const [locationFilter, setLocationFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StockStatusFilter>('all');
  const [showJournal, setShowJournal] = useState(false);

  const locationById = useMemo(
    () => new Map(state.locations.map((l) => [l.id, l.name])),
    [state.locations],
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter === 'all' && row.totalAmount <= 0 && !row.isBelowMinStock) {
        return false;
      }
      if (statusFilter === 'in-stock' && row.totalAmount <= 0) return false;
      if (statusFilter === 'expired' && row.dueStatus !== 'expired') return false;
      if (statusFilter === 'overdue' && row.dueStatus !== 'overdue') return false;
      if (statusFilter === 'due-soon' && row.dueStatus !== 'due-soon') return false;
      if (statusFilter === 'below-min' && !row.isBelowMinStock) return false;

      if (
        locationFilter !== 'all'
        && !row.locationsInStock.includes(locationFilter)
      ) {
        return false;
      }
      if (groupFilter !== 'all' && row.product.productGroupId !== groupFilter) {
        return false;
      }
      if (q) {
        const hay = [
          row.product.name,
          row.product.description,
          row.groupName,
          row.product.barcode,
          ...row.locationsInStock,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, search, locationFilter, groupFilter, statusFilter]);

  const toggleStatusCard = (target: StockStatusFilter) => {
    setStatusFilter((prev) => (prev === target ? 'all' : target));
  };

  const clearFilters = () => {
    setSearch('');
    setLocationFilter('all');
    setGroupFilter('all');
    setStatusFilter('all');
  };

  const hasFilters =
    search.trim().length > 0
    || locationFilter !== 'all'
    || groupFilter !== 'all'
    || statusFilter !== 'all';

  const currency = state.settings.currencySymbol || '$';
  const urgentForRescue = summary.dueSoonCount + summary.overdueCount;

  return (
    <section data-testid="grocy-stock-overview" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Stock overview</h1>
          <p className="text-sm text-[var(--grocy-muted)]">
            {summary.inStockProductCount} products in stock · {summary.totalEntries} batches ·{' '}
            {currency}
            {summary.totalValue.toFixed(2)} est. value
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {urgentForRescue > 0 && (
            <button
              type="button"
              data-testid="grocy-rescue-expiring-cta"
              onClick={onOpenRescueMeals}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-400/30 dark:bg-amber-950/50 dark:text-amber-200 dark:hover:bg-amber-900/50"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Rescue {urgentForRescue} expiring items with AI</span>
            </button>
          )}
          <button
            type="button"
            data-testid="grocy-toggle-journal"
            onClick={() => setShowJournal((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
              showJournal
                ? 'border-[var(--grocy-brand)] bg-[var(--grocy-brand)]/10 text-[var(--grocy-brand)]'
                : 'border-[var(--grocy-border)] bg-[var(--grocy-surface)] text-[var(--grocy-text)] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <History className="h-4 w-4" aria-hidden="true" />
            <span>Journal ({state.stockJournal.length})</span>
          </button>
        </div>
      </div>

      {/* Authentic Grocy color-coded status ribbon */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <button
          type="button"
          data-testid="grocy-filter-expired"
          aria-pressed={statusFilter === 'expired'}
          onClick={() => toggleStatusCard('expired')}
          className={`grocy-ribbon-expired rounded-lg px-3.5 py-2.5 text-left transition-all ${
            statusFilter === 'expired' ? 'ring-2 ring-red-600 ring-offset-1 dark:ring-offset-neutral-900' : 'hover:brightness-95'
          }`}
        >
          <div className="text-xl font-bold leading-tight">{summary.expiredCount}</div>
          <div className="mt-0.5 text-xs font-semibold">
            {summary.expiredCount === 1 ? 'Product expired' : 'Products expired'}
          </div>
        </button>

        <button
          type="button"
          data-testid="grocy-filter-overdue"
          aria-pressed={statusFilter === 'overdue'}
          onClick={() => toggleStatusCard('overdue')}
          className={`grocy-ribbon-overdue rounded-lg px-3.5 py-2.5 text-left transition-all ${
            statusFilter === 'overdue' ? 'ring-2 ring-slate-500 ring-offset-1 dark:ring-offset-neutral-900' : 'hover:brightness-95'
          }`}
        >
          <div className="text-xl font-bold leading-tight">{summary.overdueCount}</div>
          <div className="mt-0.5 text-xs font-semibold">
            {summary.overdueCount === 1 ? 'Product overdue' : 'Products overdue'}
          </div>
        </button>

        <button
          type="button"
          data-testid="grocy-filter-duesoon"
          aria-pressed={statusFilter === 'due-soon'}
          onClick={() => toggleStatusCard('due-soon')}
          className={`grocy-ribbon-duesoon rounded-lg px-3.5 py-2.5 text-left transition-all ${
            statusFilter === 'due-soon' ? 'ring-2 ring-amber-500 ring-offset-1 dark:ring-offset-neutral-900' : 'hover:brightness-95'
          }`}
        >
          <div className="text-xl font-bold leading-tight">{summary.dueSoonCount}</div>
          <div className="mt-0.5 text-xs font-semibold">
            Due within {state.settings.dueSoonDays} days
          </div>
        </button>

        <button
          type="button"
          data-testid="grocy-filter-belowmin"
          aria-pressed={statusFilter === 'below-min'}
          onClick={() => toggleStatusCard('below-min')}
          className={`grocy-ribbon-missing rounded-lg px-3.5 py-2.5 text-left transition-all ${
            statusFilter === 'below-min' ? 'ring-2 ring-blue-600 ring-offset-1 dark:ring-offset-neutral-900' : 'hover:brightness-95'
          }`}
        >
          <div className="text-xl font-bold leading-tight">{summary.belowMinStockCount}</div>
          <div className="mt-0.5 text-xs font-semibold">Below min. stock</div>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-surface)] p-3 sm:grid-cols-2 lg:grid-cols-12">
        <div className="relative lg:col-span-4">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--grocy-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            data-testid="grocy-stock-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search products, locations, barcodes..."
            aria-label="Search stock"
            className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent py-1.5 pr-3 pl-9 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
          />
        </div>

        <div className="lg:col-span-2">
          <select
            data-testid="grocy-stock-location-filter"
            aria-label="Filter by location"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="w-full rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-2.5 py-1.5 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
          >
            <option value="all">Location: All</option>
            {state.locations.map((loc) => (
              <option key={loc.id} value={loc.name}>
                {loc.name}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-3">
          <select
            data-testid="grocy-stock-group-filter"
            aria-label="Filter by product group"
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="w-full rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-2.5 py-1.5 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
          >
            <option value="all">Product group: All</option>
            {state.productGroups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 lg:col-span-3">
          <select
            data-testid="grocy-stock-status-filter"
            aria-label="Filter by stock status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StockStatusFilter)}
            className="w-full rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-2.5 py-1.5 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
          >
            <option value="all">Status: Active & Missing</option>
            <option value="expired">Expired</option>
            <option value="overdue">Overdue (best-before)</option>
            <option value="due-soon">Due soon (≤ {state.settings.dueSoonDays}d)</option>
            <option value="below-min">Below min. stock</option>
            <option value="in-stock">In stock only</option>
          </select>

          {hasFilters && (
            <button
              type="button"
              data-testid="grocy-stock-clear-filters"
              onClick={clearFilters}
              title="Clear filters"
              aria-label="Clear filters"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--grocy-border)] text-[var(--grocy-muted)] hover:bg-black/5 hover:text-[var(--grocy-text)] dark:hover:bg-white/10"
            >
              <FilterX className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Main Stock Overview Table */}
      <div className="overflow-x-auto rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-surface)] shadow-xs">
        <table data-testid="grocy-stock-table" className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--grocy-border)] text-xs font-semibold tracking-wide text-[var(--grocy-muted)] uppercase">
              <th className="px-3.5 py-2.5">Actions</th>
              <th className="px-3.5 py-2.5">Product</th>
              <th className="px-3.5 py-2.5">Location</th>
              <th className="px-3.5 py-2.5">Amount</th>
              <th className="px-3.5 py-2.5">Next due date</th>
              <th className="hidden px-3.5 py-2.5 text-right sm:table-cell">Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--grocy-border)]">
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[var(--grocy-muted)]">
                  No stock items match your current filter.
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => {
                const rowHighlight =
                  row.dueStatus === 'expired'
                    ? 'grocy-row-expired'
                    : row.dueStatus === 'overdue'
                      ? 'grocy-row-overdue'
                      : row.dueStatus === 'due-soon'
                        ? 'grocy-row-duesoon'
                        : '';

                const canConsume = row.totalAmount > 0;
                const canOpen = row.unopenedAmount > 0;

                return (
                  <tr
                    key={row.product.id}
                    data-testid={`grocy-stock-row-${row.product.id}`}
                    className={`transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03] ${rowHighlight}`}
                  >
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          data-testid={`grocy-consume-btn-${row.product.id}`}
                          disabled={!canConsume}
                          onClick={() => onQuickConsume(row.product.id, false)}
                          title={`Consume 1 ${row.product.unit} of ${row.product.name}`}
                          aria-label={`Consume 1 ${row.product.unit} of ${row.product.name}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-emerald-600 text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          data-testid={`grocy-open-btn-${row.product.id}`}
                          disabled={!canOpen}
                          onClick={() => onQuickOpen(row.product.id)}
                          title={`Mark 1 ${row.product.unit} of ${row.product.name} as opened`}
                          aria-label={`Mark 1 ${row.product.unit} of ${row.product.name} as opened`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-sky-600 text-white transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <PackageOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          data-testid={`grocy-spoil-btn-${row.product.id}`}
                          disabled={!canConsume}
                          onClick={() => onQuickConsume(row.product.id, true)}
                          title={`Mark 1 ${row.product.unit} of ${row.product.name} as spoiled`}
                          aria-label={`Mark 1 ${row.product.unit} of ${row.product.name} as spoiled`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-red-400/50 text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-35 dark:text-red-300 dark:hover:bg-red-950/60"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          data-testid={`grocy-purchase-quick-${row.product.id}`}
                          onClick={() => onQuickPurchase(row.product.id)}
                          title={`Purchase ${row.product.name}`}
                          aria-label={`Purchase ${row.product.name}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--grocy-border)] text-[var(--grocy-text)] transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          data-testid={`grocy-transfer-quick-${row.product.id}`}
                          disabled={!canConsume}
                          onClick={() => onQuickTransfer(row.product.id)}
                          title={`Transfer ${row.product.name} to another location`}
                          aria-label={`Transfer ${row.product.name}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--grocy-border)] text-[var(--grocy-text)] transition-colors hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-35 dark:hover:bg-white/10"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          data-testid={`grocy-add-cart-${row.product.id}`}
                          onClick={() => onQuickAddToShopping(row.product.id)}
                          title={`Add ${row.product.name} to Shopping List`}
                          aria-label={`Add ${row.product.name} to Shopping List`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--grocy-border)] text-[var(--grocy-text)] transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>

                    <td className="px-3.5 py-2.5">
                      <div className="font-semibold text-[var(--grocy-text)]">
                        {row.product.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--grocy-muted)]">
                        <span>{row.groupName}</span>
                        {row.isBelowMinStock && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-blue-100 px-1.5 py-0.5 font-medium text-blue-800 dark:bg-blue-900/50 dark:text-blue-200">
                            Below min ({row.product.minStockAmount})
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-3.5 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {row.locationsInStock.map((locName) => (
                          <span
                            key={locName}
                            className="inline-flex rounded-md border border-[var(--grocy-border)] bg-[var(--grocy-canvas)] px-2 py-0.5 text-xs font-medium"
                          >
                            {locName}
                          </span>
                        ))}
                      </div>
                    </td>

                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      <div className="font-semibold">
                        {row.totalAmount} {row.product.unit}
                        {row.totalAmount !== 1 ? 's' : ''}
                      </div>
                      {row.openedAmount > 0 && (
                        <div className="text-xs font-medium text-sky-700 dark:text-sky-300">
                          {row.openedAmount} opened
                        </div>
                      )}
                    </td>

                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      {row.nextDueDate ? (
                        <div>
                          <div className="flex items-center gap-1.5 font-mono text-xs font-medium">
                            {row.dueStatus === 'expired' && (
                              <AlertTriangle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
                            )}
                            {row.dueStatus === 'due-soon' && (
                              <Clock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                            )}
                            <span>
                              {row.nextDueDate === NEVER_OVERDUE_DATE ? 'Never' : row.nextDueDate}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <span
                              className={`inline-flex rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                row.dueStatus === 'expired'
                                  ? 'bg-red-200/80 text-red-900 dark:bg-red-900/70 dark:text-red-100'
                                  : row.dueStatus === 'overdue'
                                    ? 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100'
                                    : row.dueStatus === 'due-soon'
                                      ? 'bg-amber-200/80 text-amber-950 dark:bg-amber-900/70 dark:text-amber-100'
                                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                              }`}
                            >
                              {row.dueStatus === 'expired'
                                ? 'Expired'
                                : row.dueStatus === 'overdue'
                                  ? 'Overdue'
                                  : row.dueStatus === 'due-soon'
                                    ? 'Due soon'
                                    : 'Fresh'}
                            </span>
                            <span className="text-xs italic text-[var(--grocy-muted)]">
                              {formatRelativeDueLabel(row.daysUntilDue, row.nextDueDate)}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-[var(--grocy-muted)]">Out of stock</span>
                      )}
                    </td>

                    <td className="hidden whitespace-nowrap px-3.5 py-2.5 text-right font-mono text-xs sm:table-cell">
                      {currency}
                      {row.estimatedValue.toFixed(2)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Optional Stock Journal Drawer Panel */}
      {showJournal && (
        <div
          data-testid="grocy-stock-journal"
          className="rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-surface)] p-4"
        >
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold">Recent stock journal</h2>
            <span className="text-xs text-[var(--grocy-muted)]">Latest 20 transactions</span>
          </div>
          {state.stockJournal.length === 0 ? (
            <p className="text-sm text-[var(--grocy-muted)]">No transactions recorded yet.</p>
          ) : (
            <div className="divide-y divide-[var(--grocy-border)] text-sm">
              {state.stockJournal.slice(0, 20).map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase ${
                        entry.transactionType === 'purchase'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
                          : entry.transactionType === 'spoil'
                            ? 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200'
                            : entry.transactionType === 'transfer'
                              ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200'
                              : entry.transactionType === 'open'
                                ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200'
                                : 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {entry.transactionType}
                    </span>
                    <span className="font-medium">{entry.productName}</span>
                    <span className="text-[var(--grocy-muted)]">
                      {entry.amount} {entry.unit}
                    </span>
                    <span className="text-xs text-[var(--grocy-muted)]">
                      ({locationById.get(entry.locationId) ?? entry.locationId}
                      {entry.toLocationId
                        ? ` → ${locationById.get(entry.toLocationId) ?? entry.toLocationId}`
                        : ''}
                      )
                    </span>
                  </div>
                  <div className="text-xs text-[var(--grocy-muted)]">
                    {entry.note && <span className="mr-2">{entry.note}</span>}
                    <span className="font-mono">{entry.timestamp.slice(0, 10)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

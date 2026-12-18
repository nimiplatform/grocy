import { ArrowRightLeft, CheckCircle2, MinusCircle, PlusCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  addDaysToIso,
  getTodayIso,
  NEVER_OVERDUE_DATE,
  parseGrocyDateShorthand,
} from '../grocy/stockMath';
import type { GrocyState, StockOverviewRow } from '../grocy/types';

export type OperationMode = 'purchase' | 'consume' | 'transfer';

export interface StockOperationsViewProps {
  readonly state: GrocyState;
  readonly rows: readonly StockOverviewRow[];
  readonly initialMode?: OperationMode;
  readonly initialProductId?: string;
  readonly onPurchase: (input: {
    readonly productId: string;
    readonly amount: number;
    readonly bestBeforeDate: string;
    readonly locationId: string;
    readonly price: number;
    readonly store: string;
    readonly note: string;
  }) => void;
  readonly onConsume: (input: {
    readonly productId: string;
    readonly amount: number;
    readonly locationId?: string;
    readonly spoiled: boolean;
    readonly note: string;
  }) => void;
  readonly onTransfer: (input: {
    readonly productId: string;
    readonly fromLocationId: string;
    readonly toLocationId: string;
    readonly amount: number;
    readonly note: string;
  }) => void;
}

export function StockOperationsView({
  state,
  rows,
  initialMode = 'purchase',
  initialProductId,
  onPurchase,
  onConsume,
  onTransfer,
}: StockOperationsViewProps) {
  const [mode, setMode] = useState<OperationMode>(initialMode);
  const firstProductId = initialProductId || state.products[0]?.id || '';
  const [productId, setProductId] = useState(firstProductId);
  const [amount, setAmount] = useState('1');
  const [dueInput, setDueInput] = useState('');
  const [locationId, setLocationId] = useState('');
  const [price, setPrice] = useState('');
  const [priceType, setPriceType] = useState<'unit' | 'total'>('unit');
  const [store, setStore] = useState('');
  const [note, setNote] = useState('');
  const [spoiled, setSpoiled] = useState(false);
  const [fromLocationId, setFromLocationId] = useState('');
  const [toLocationId, setToLocationId] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialProductId) {
      setProductId(initialProductId);
    }
  }, [initialProductId]);

  const selectedProduct = useMemo(
    () => state.products.find((p) => p.id === productId) ?? state.products[0] ?? null,
    [state.products, productId],
  );

  const selectedRow = useMemo(
    () => rows.find((r) => r.product.id === selectedProduct?.id) ?? null,
    [rows, selectedProduct],
  );

  useEffect(() => {
    if (!selectedProduct) return;
    const today = getTodayIso();
    const defaultDue =
      selectedProduct.defaultBestBeforeDays < 0
        ? NEVER_OVERDUE_DATE
        : addDaysToIso(today, Math.max(1, selectedProduct.defaultBestBeforeDays));
    setDueInput(defaultDue);
    setLocationId(selectedProduct.defaultLocationId);
    setPrice(selectedProduct.lastUnitPrice > 0 ? String(selectedProduct.lastUnitPrice) : '');

    const firstStockLoc = selectedRow?.entries[0]?.locationId ?? selectedProduct.defaultLocationId;
    setFromLocationId(firstStockLoc);
    const altLoc = state.locations.find((l) => l.id !== firstStockLoc)?.id ?? firstStockLoc;
    setToLocationId(altLoc);
  }, [selectedProduct?.id]);

  const resolvedDueDate = useMemo(
    () => parseGrocyDateShorthand(dueInput, getTodayIso()),
    [dueInput],
  );

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedProduct) return;
    const numericAmount = Number.parseFloat(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) return;

    if (mode === 'purchase') {
      const due = resolvedDueDate ?? addDaysToIso(getTodayIso(), Math.max(1, selectedProduct.defaultBestBeforeDays));
      const numericPrice = Number.parseFloat(price);
      const unitPrice =
        Number.isFinite(numericPrice) && numericPrice >= 0
          ? priceType === 'total'
            ? Math.round((numericPrice / numericAmount) * 100) / 100
            : numericPrice
          : selectedProduct.lastUnitPrice;

      onPurchase({
        productId: selectedProduct.id,
        amount: numericAmount,
        bestBeforeDate: due,
        locationId: locationId || selectedProduct.defaultLocationId,
        price: unitPrice,
        store,
        note,
      });
      setFeedback(`Purchased ${numericAmount} ${selectedProduct.unit} of ${selectedProduct.name} (due ${due}).`);
      setNote('');
      return;
    }

    if (mode === 'consume') {
      onConsume({
        productId: selectedProduct.id,
        amount: numericAmount,
        spoiled,
        note,
      });
      setFeedback(
        `${spoiled ? 'Spoiled' : 'Consumed'} ${numericAmount} ${selectedProduct.unit} of ${selectedProduct.name}.`,
      );
      setSpoiled(false);
      setNote('');
      return;
    }

    if (mode === 'transfer') {
      if (!fromLocationId || !toLocationId || fromLocationId === toLocationId) return;
      onTransfer({
        productId: selectedProduct.id,
        fromLocationId,
        toLocationId,
        amount: numericAmount,
        note,
      });
      const toName = state.locations.find((l) => l.id === toLocationId)?.name ?? toLocationId;
      setFeedback(`Transferred ${numericAmount} ${selectedProduct.unit} of ${selectedProduct.name} to ${toName}.`);
      setNote('');
    }
  };

  const currency = state.settings.currencySymbol || '$';

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Stock operations</h1>
          <p className="text-sm text-[var(--grocy-muted)]">
            Purchase new batches, consume with FEFO priority, or transfer between Fridge, Pantry, and Freezer.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] p-1">
          <button
            type="button"
            data-testid="grocy-ops-tab-purchase"
            onClick={() => {
              setMode('purchase');
              setFeedback('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              mode === 'purchase'
                ? 'bg-emerald-600 text-white'
                : 'text-[var(--grocy-text)] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>Purchase</span>
          </button>
          <button
            type="button"
            data-testid="grocy-ops-tab-consume"
            onClick={() => {
              setMode('consume');
              setFeedback('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              mode === 'consume'
                ? 'bg-amber-600 text-white'
                : 'text-[var(--grocy-text)] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <MinusCircle className="h-4 w-4" aria-hidden="true" />
            <span>Consume</span>
          </button>
          <button
            type="button"
            data-testid="grocy-ops-tab-transfer"
            onClick={() => {
              setMode('transfer');
              setFeedback('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              mode === 'transfer'
                ? 'bg-[var(--grocy-brand)] text-white'
                : 'text-[var(--grocy-text)] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
            <span>Transfer</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-surface)] p-5 lg:col-span-7"
        >
          <div>
            <label htmlFor="grocy-ops-product" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--grocy-muted)]">
              Product
            </label>
            <select
              id="grocy-ops-product"
              data-testid={
                mode === 'purchase'
                  ? 'grocy-purchase-product'
                  : mode === 'consume'
                    ? 'grocy-consume-product'
                    : 'grocy-transfer-product'
              }
              value={selectedProduct?.id ?? ''}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-3 py-2 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
            >
              {state.products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name} ({product.unit})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="grocy-ops-amount" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--grocy-muted)]">
                Amount ({selectedProduct?.unit ?? 'Unit'})
              </label>
              <input
                id="grocy-ops-amount"
                type="number"
                step="any"
                min="0.01"
                required
                data-testid={
                  mode === 'purchase'
                    ? 'grocy-purchase-amount'
                    : mode === 'consume'
                      ? 'grocy-consume-amount'
                      : 'grocy-transfer-amount'
                }
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-2 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
              />
            </div>

            {mode === 'purchase' && (
              <div>
                <label htmlFor="grocy-purchase-location" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--grocy-muted)]">
                  Storage location
                </label>
                <select
                  id="grocy-purchase-location"
                  data-testid="grocy-purchase-location"
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-3 py-2 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
                >
                  {state.locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {mode === 'purchase' && (
            <>
              <div>
                <label htmlFor="grocy-purchase-due" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--grocy-muted)]">
                  Due / Best-before date (supports Grocy shorthands: +7d, +1m, YYYYMMDD, x)
                </label>
                <input
                  id="grocy-purchase-due"
                  type="text"
                  data-testid="grocy-purchase-due"
                  value={dueInput}
                  onChange={(e) => setDueInput(e.target.value)}
                  placeholder="YYYY-MM-DD or +7d or x"
                  className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-2 font-mono text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
                />
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap gap-1">
                    {['+3d', '+7d', '+14d', '+1m', 'x'].map((shorthand) => (
                      <button
                        key={shorthand}
                        type="button"
                        onClick={() => setDueInput(shorthand)}
                        className="rounded border border-[var(--grocy-border)] px-2 py-0.5 font-mono text-[11px] hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        {shorthand === 'x' ? 'Never (x)' : shorthand}
                      </button>
                    ))}
                  </div>
                  <span className="font-mono text-[var(--grocy-muted)]">
                    {resolvedDueDate
                      ? resolvedDueDate === NEVER_OVERDUE_DATE
                        ? 'Resolved: Never overdue'
                        : `Resolved: ${resolvedDueDate}`
                      : 'Enter valid date or shorthand'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="grocy-purchase-price" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--grocy-muted)]">
                    Price ({currency})
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="grocy-purchase-price"
                      type="number"
                      step="0.01"
                      min="0"
                      data-testid="grocy-purchase-price"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      placeholder="0.00"
                      className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-2 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
                    />
                    <select
                      aria-label="Price type"
                      value={priceType}
                      onChange={(e) => setPriceType(e.target.value as 'unit' | 'total')}
                      className="rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-2 text-xs"
                    >
                      <option value="unit">Unit</option>
                      <option value="total">Total</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="grocy-purchase-store" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--grocy-muted)]">
                    Store
                  </label>
                  <input
                    id="grocy-purchase-store"
                    type="text"
                    data-testid="grocy-purchase-store"
                    value={store}
                    onChange={(e) => setStore(e.target.value)}
                    placeholder="e.g. Trader Joe’s, Costco"
                    className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-2 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
                  />
                </div>
              </div>
            </>
          )}

          {mode === 'consume' && (
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                data-testid="grocy-consume-spoiled"
                checked={spoiled}
                onChange={(e) => setSpoiled(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--grocy-border)]"
              />
              <span>Mark as spoiled (discarded past expiry)</span>
            </label>
          )}

          {mode === 'transfer' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="grocy-transfer-from" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--grocy-muted)]">
                  From location
                </label>
                <select
                  id="grocy-transfer-from"
                  data-testid="grocy-transfer-from"
                  value={fromLocationId}
                  onChange={(e) => setFromLocationId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-3 py-2 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
                >
                  {state.locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="grocy-transfer-to" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--grocy-muted)]">
                  To location
                </label>
                <select
                  id="grocy-transfer-to"
                  data-testid="grocy-transfer-to"
                  value={toLocationId}
                  onChange={(e) => setToLocationId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-3 py-2 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
                >
                  {state.locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} {loc.isFreezer ? '(Freezer)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="grocy-ops-note" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--grocy-muted)]">
              Note (optional)
            </label>
            <input
              id="grocy-ops-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional shelf or batch note"
              className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-2 text-sm focus:border-[var(--grocy-brand)] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            data-testid={
              mode === 'purchase'
                ? 'grocy-purchase-submit'
                : mode === 'consume'
                  ? 'grocy-consume-submit'
                  : 'grocy-transfer-submit'
            }
            disabled={
              !selectedProduct
              || (mode === 'consume' && (selectedRow?.totalAmount ?? 0) <= 0)
              || (mode === 'transfer' && fromLocationId === toLocationId)
            }
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--grocy-brand)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--grocy-brand-hover)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {mode === 'purchase'
              ? 'Record Purchase'
              : mode === 'consume'
                ? spoiled
                  ? 'Mark as Spoiled'
                  : 'Record Consume'
                : 'Transfer Stock'}
          </button>
        </form>

        {/* Product Stock Card (authentic Grocy right-hand productcard) */}
        <aside className="rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-surface)] p-5 lg:col-span-5">
          {selectedProduct && selectedRow ? (
            <div className="space-y-3">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-[var(--grocy-muted)]">
                  Product overview
                </div>
                <h2 className="mt-0.5 text-lg font-bold">{selectedProduct.name}</h2>
                {selectedProduct.description && (
                  <p className="text-sm text-[var(--grocy-muted)]">{selectedProduct.description}</p>
                )}
              </div>

              <dl className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-canvas)] p-3 text-sm">
                <div>
                  <dt className="text-xs text-[var(--grocy-muted)]">Current stock</dt>
                  <dd className="font-semibold">
                    {selectedRow.totalAmount} {selectedProduct.unit}
                    {selectedRow.openedAmount > 0 ? ` (${selectedRow.openedAmount} opened)` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--grocy-muted)]">Min. stock</dt>
                  <dd className="font-semibold">
                    {selectedProduct.minStockAmount} {selectedProduct.unit}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--grocy-muted)]">Next due date</dt>
                  <dd className="font-mono text-xs font-semibold">
                    {selectedRow.nextDueDate ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--grocy-muted)]">Last price</dt>
                  <dd className="font-mono text-xs font-semibold">
                    {currency}
                    {selectedProduct.lastUnitPrice.toFixed(2)}
                  </dd>
                </div>
              </dl>

              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--grocy-muted)]">
                  Active batches (FEFO order)
                </h3>
                {selectedRow.entries.length === 0 ? (
                  <p className="text-xs text-[var(--grocy-muted)]">No batches currently in stock.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {selectedRow.entries.map((entry) => {
                      const locName =
                        state.locations.find((l) => l.id === entry.locationId)?.name ?? entry.locationId;
                      return (
                        <li
                          key={entry.id}
                          className="flex items-center justify-between rounded-md border border-[var(--grocy-border)] px-2.5 py-1.5"
                        >
                          <div>
                            <span className="font-semibold">
                              {entry.amount} {selectedProduct.unit}
                            </span>{' '}
                            · <span>{locName}</span>
                            {entry.opened && (
                              <span className="ml-1.5 rounded bg-sky-100 px-1 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-900/50 dark:text-sky-200">
                                Opened
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[var(--grocy-muted)]">
                            Due {entry.bestBeforeDate}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <p className="text-sm text-[var(--grocy-muted)]">Select a product to inspect stock.</p>
          )}
        </aside>
      </div>
    </section>
  );
}

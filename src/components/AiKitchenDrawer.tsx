import {
  Camera,
  Check,
  ChefHat,
  PackagePlus,
  ReceiptText,
  ShoppingBasket,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { GrocyState, StockOverviewRow } from '../grocy/types';
import {
  runReceiptPhotoOcr,
  streamParseReceiptPurchases,
  streamRescueMealPlan,
  streamSmartRestockList,
  type ParsedPurchaseDraft,
  type RescueMealSuggestion,
  type RestockSuggestion,
} from '../nimi/chef';

export type AiKitchenTab = 'rescue' | 'receipt' | 'restock';

export interface AiKitchenDrawerProps {
  readonly open: boolean;
  readonly tab: AiKitchenTab;
  readonly onChangeTab: (tab: AiKitchenTab) => void;
  readonly onClose: () => void;
  readonly state: GrocyState;
  readonly rows: readonly StockOverviewRow[];
  readonly onAddMissingToShopping: (
    items: readonly { readonly name: string; readonly amount: number; readonly unit: string; readonly note?: string }[],
  ) => void;
  readonly onApplyReceiptDrafts: (drafts: readonly ParsedPurchaseDraft[]) => void;
}

const SAMPLE_RECEIPT = `TRADER JOE'S #142
2x Organic Whole Milk 1L        $8.50
1x Baby Spinach 6oz             $3.49
1x Greek Yogurt Plain Tub       $5.29
2x Fresh Salmon Fillets        $13.00
1x Extra Virgin Olive Oil      $14.50
1x Frozen Shelled Edamame       $3.29
SUBTOTAL                       $48.07`;

export function AiKitchenDrawer({
  open,
  tab,
  onChangeTab,
  onClose,
  state,
  rows,
  onAddMissingToShopping,
  onApplyReceiptDrafts,
}: AiKitchenDrawerProps) {
  const [preference, setPreference] = useState('30-minute zero-waste weeknight dinner');
  const [rescueBusy, setRescueBusy] = useState(false);
  const [rescueRaw, setRescueRaw] = useState('');
  const [rescueMeals, setRescueMeals] = useState<RescueMealSuggestion[]>([]);
  const [rescueAddedIds, setRescueAddedIds] = useState<Record<string, boolean>>({});

  const [receiptText, setReceiptText] = useState('');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptRaw, setReceiptRaw] = useState('');
  const [receiptDrafts, setReceiptDrafts] = useState<ParsedPurchaseDraft[]>([]);
  const [receiptAppliedNotice, setReceiptAppliedNotice] = useState('');

  const [restockGoal, setRestockGoal] = useState('Weekly household restock prioritizing low-stock staples');
  const [restockBusy, setRestockBusy] = useState(false);
  const [restockRaw, setRestockRaw] = useState('');
  const [restockItems, setRestockItems] = useState<RestockSuggestion[]>([]);
  const [restockAppliedNotice, setRestockAppliedNotice] = useState('');

  const [errorMessage, setErrorMessage] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const ocrFileRef = useRef<HTMLInputElement | null>(null);

  const anyBusy = rescueBusy || receiptBusy || restockBusy || ocrBusy;

  const expiringRows = rows.filter(
    (r) => r.totalAmount > 0 && (r.dueStatus === 'due-soon' || r.dueStatus === 'overdue'),
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.activeElement?.tagName.toUpperCase() === 'NIMI-SHELL') return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const stopActive = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  if (!open) return null;

  const handleRunRescueMeals = async () => {
    stopActive();
    const controller = new AbortController();
    abortRef.current = controller;
    setRescueBusy(true);
    setErrorMessage('');
    setRescueRaw('');
    setRescueMeals([]);

    const outcome = await streamRescueMealPlan({
      expiringRows,
      pantryRows: rows,
      preference,
      signal: controller.signal,
      onDelta: (_d, acc) => setRescueRaw(acc),
    });

    if (abortRef.current === controller) abortRef.current = null;
    setRescueBusy(false);

    if (outcome.status === 'connection-required' || outcome.status === 'cancelled') return;
    if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
      return;
    }
    setRescueMeals([...outcome.meals]);
  };

  const handleReceiptOcrFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const allowed = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
    const mimeType = allowed.has(file.type)
      ? (file.type as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif')
      : 'image/jpeg';

    stopActive();
    const controller = new AbortController();
    abortRef.current = controller;
    setOcrBusy(true);
    setErrorMessage('');
    setReceiptAppliedNotice('');

    const bytes = new Uint8Array(await file.arrayBuffer());
    const outcome = await runReceiptPhotoOcr({
      fileBytes: bytes,
      mimeType,
      signal: controller.signal,
    });

    if (abortRef.current === controller) abortRef.current = null;
    setOcrBusy(false);

    if (outcome.status === 'connection-required' || outcome.status === 'cancelled') return;
    if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
      return;
    }
    setReceiptText(outcome.text);
  };

  const handleParseReceipt = async () => {
    if (!receiptText.trim()) return;
    stopActive();
    const controller = new AbortController();
    abortRef.current = controller;
    setReceiptBusy(true);
    setErrorMessage('');
    setReceiptRaw('');
    setReceiptDrafts([]);
    setReceiptAppliedNotice('');

    const outcome = await streamParseReceiptPurchases({
      receiptText,
      products: state.products,
      locations: state.locations,
      signal: controller.signal,
      onDelta: (_d, acc) => setReceiptRaw(acc),
    });

    if (abortRef.current === controller) abortRef.current = null;
    setReceiptBusy(false);

    if (outcome.status === 'connection-required' || outcome.status === 'cancelled') return;
    if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
      return;
    }
    setReceiptDrafts([...outcome.drafts]);
  };

  const handleRunRestock = async () => {
    stopActive();
    const controller = new AbortController();
    abortRef.current = controller;
    setRestockBusy(true);
    setErrorMessage('');
    setRestockRaw('');
    setRestockItems([]);
    setRestockAppliedNotice('');

    const outcome = await streamSmartRestockList({
      rows,
      recentJournal: state.stockJournal,
      goalNote: restockGoal,
      products: state.products,
      signal: controller.signal,
      onDelta: (_d, acc) => setRestockRaw(acc),
    });

    if (abortRef.current === controller) abortRef.current = null;
    setRestockBusy(false);

    if (outcome.status === 'connection-required' || outcome.status === 'cancelled') return;
    if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
      return;
    }
    setRestockItems([...outcome.suggestions]);
  };

  const selectedReceiptDrafts = receiptDrafts.filter((d) => d.selected);
  const selectedRestockItems = restockItems.filter((i) => i.selected);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/45 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="grocy-ai-drawer-title"
        data-testid="grocy-ai-drawer"
        className="flex h-full w-full max-w-xl flex-col border-l border-[var(--grocy-border)] bg-[var(--grocy-surface)] shadow-2xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--grocy-border)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[var(--grocy-brand)]" aria-hidden="true" />
            <h2 id="grocy-ai-drawer-title" className="text-base font-bold">
              AI Kitchen & Pantry Assistant
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <nimi-model-pill slot-id="chef" />
            <button
              type="button"
              data-testid="grocy-ai-close-btn"
              onClick={() => {
                stopActive();
                onClose();
              }}
              aria-label="Close AI Kitchen drawer"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--grocy-muted)] hover:bg-black/5 hover:text-[var(--grocy-text)] dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Drawer Tabs */}
        <div className="flex border-b border-[var(--grocy-border)] px-4 pt-2">
          {[
            { id: 'rescue' as const, label: 'Rescue Meals', testId: 'grocy-ai-tab-rescue', icon: ChefHat },
            { id: 'receipt' as const, label: 'Receipt → Stock', testId: 'grocy-ai-tab-receipt', icon: ReceiptText },
            { id: 'restock' as const, label: 'Smart Restock', testId: 'grocy-ai-tab-restock', icon: ShoppingBasket },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                onClick={() => {
                  setErrorMessage('');
                  onChangeTab(item.id);
                }}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[var(--grocy-brand)] text-[var(--grocy-brand)]'
                    : 'border-transparent text-[var(--grocy-muted)] hover:text-[var(--grocy-text)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Drawer Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <p className="rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-canvas)] px-3 py-2 text-xs text-[var(--grocy-muted)]">
            AI-generated suggestions run on demand via Nimi Runtime — always review quantities, expiry dates, and ingredients before saving to Stock or Shopping List.
          </p>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-lg border border-red-400/50 bg-red-50 px-3 py-2 text-xs font-medium text-red-800 dark:bg-red-950/60 dark:text-red-200"
            >
              {errorMessage}
            </div>
          )}

          {/* TAB 1: Zero-Waste Rescue Meals */}
          {tab === 'rescue' && (
            <div className="space-y-3.5">
              <div>
                <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--grocy-muted)]">
                  Priority expiring / overdue items ({expiringRows.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {expiringRows.length === 0 ? (
                    <span className="text-xs text-[var(--grocy-muted)]">
                      No urgent items — AI will cook from your stocked pantry.
                    </span>
                  ) : (
                    expiringRows.map((row) => (
                      <span
                        key={row.product.id}
                        className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-950 dark:bg-amber-900/50 dark:text-amber-100"
                      >
                        {row.product.name} ({row.totalAmount} {row.product.unit})
                      </span>
                    ))
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="grocy-rescue-pref" className="mb-1 block text-xs font-semibold text-[var(--grocy-muted)]">
                  Meal preference or constraint
                </label>
                <input
                  id="grocy-rescue-pref"
                  type="text"
                  data-testid="grocy-ai-rescue-preference"
                  value={preference}
                  onChange={(e) => setPreference(e.target.value)}
                  className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-2 text-sm"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="grocy-ai-rescue-run"
                  disabled={anyBusy}
                  onClick={handleRunRescueMeals}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--grocy-brand)] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[var(--grocy-brand-hover)] disabled:opacity-50"
                >
                  <ChefHat className="h-4 w-4" aria-hidden="true" />
                  <span>{rescueBusy ? 'Planning rescue meals...' : 'Generate Rescue Meals'}</span>
                </button>

                {rescueBusy && (
                  <button
                    type="button"
                    data-testid="grocy-ai-stop-btn"
                    onClick={stopActive}
                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700"
                  >
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Stop</span>
                  </button>
                )}
              </div>

              {rescueBusy && rescueRaw && (
                <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-canvas)] p-3 font-mono text-xs">
                  {rescueRaw}
                </pre>
              )}

              {rescueMeals.length > 0 && (
                <div className="space-y-3">
                  {rescueMeals.map((meal) => (
                    <article
                      key={meal.id}
                      className="space-y-2.5 rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-canvas)] p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--grocy-brand)]">
                            AI rescue suggestion · ~{meal.prepMinutes} min
                          </span>
                          <h3 className="text-sm font-bold">{meal.title}</h3>
                        </div>
                      </div>
                      {meal.summary && <p className="text-xs text-[var(--grocy-muted)]">{meal.summary}</p>}
                      {meal.usesExpiring.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {meal.usesExpiring.map((item) => (
                            <span
                              key={item}
                              className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200"
                            >
                              Rescues: {item}
                            </span>
                          ))}
                        </div>
                      )}
                      {meal.steps.length > 0 && (
                        <ol className="list-decimal space-y-1 pl-4 text-xs">
                          {meal.steps.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ol>
                      )}
                      {meal.missingIngredients.length > 0 && (
                        <div className="border-t border-[var(--grocy-border)] pt-2">
                          <div className="mb-1.5 text-[11px] font-semibold text-[var(--grocy-muted)]">
                            Missing ingredients: {meal.missingIngredients.map((m) => `${m.amount} ${m.unit} ${m.name}`).join(', ')}
                          </div>
                          <button
                            type="button"
                            data-testid={`grocy-ai-rescue-add-missing-${meal.id}`}
                            disabled={rescueAddedIds[meal.id]}
                            onClick={() => {
                              onAddMissingToShopping(
                                meal.missingIngredients.map((m) => ({
                                  name: m.name,
                                  amount: m.amount,
                                  unit: m.unit,
                                  note: `For AI rescue meal: ${meal.title}`,
                                })),
                              );
                              setRescueAddedIds((prev) => ({ ...prev, [meal.id]: true }));
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {rescueAddedIds[meal.id]
                                ? 'Added to Shopping List'
                                : 'Add missing ingredients to Shopping List'}
                            </span>
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Receipt Photo OCR & Purchase Parser */}
          {tab === 'receipt' && (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-canvas)] px-3 py-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="grocy-ai-receipt-ocr-btn"
                    disabled={anyBusy}
                    onClick={() => ocrFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-2.5 py-1.5 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-50"
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{ocrBusy ? 'Scanning receipt...' : 'Scan Receipt Photo (OCR)'}</span>
                  </button>
                  <input
                    ref={ocrFileRef}
                    data-testid="grocy-ai-receipt-ocr-file"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleReceiptOcrFile}
                    className="hidden"
                  />
                </div>
                <nimi-model-pill slot-id="ocr" />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor="grocy-receipt-input" className="text-xs font-semibold text-[var(--grocy-muted)]">
                    Paste grocery receipt or shopping notes
                  </label>
                  <button
                    type="button"
                    onClick={() => setReceiptText(SAMPLE_RECEIPT)}
                    className="text-xs font-medium text-[var(--grocy-brand)] underline"
                  >
                    Load sample receipt
                  </button>
                </div>
                <textarea
                  id="grocy-receipt-input"
                  data-testid="grocy-ai-receipt-input"
                  rows={5}
                  value={receiptText}
                  onChange={(e) => setReceiptText(e.target.value)}
                  placeholder="2x Whole Milk $8.50&#10;1x Organic Baby Spinach $3.49..."
                  className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent p-2.5 font-mono text-xs"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="grocy-ai-receipt-parse"
                  disabled={anyBusy || !receiptText.trim()}
                  onClick={handleParseReceipt}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--grocy-brand)] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[var(--grocy-brand-hover)] disabled:opacity-50"
                >
                  <ReceiptText className="h-4 w-4" aria-hidden="true" />
                  <span>{receiptBusy ? 'Parsing receipt...' : 'Parse into Purchases'}</span>
                </button>
                {anyBusy && (
                  <button
                    type="button"
                    data-testid="grocy-ai-stop-btn"
                    onClick={stopActive}
                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700"
                  >
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Stop</span>
                  </button>
                )}
              </div>

              {receiptBusy && receiptRaw && (
                <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-canvas)] p-3 font-mono text-xs">
                  {receiptRaw}
                </pre>
              )}

              {receiptAppliedNotice && (
                <div role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
                  {receiptAppliedNotice}
                </div>
              )}

              {receiptDrafts.length > 0 && (
                <div className="space-y-2.5 rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-canvas)] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">
                      AI Purchase Drafts ({selectedReceiptDrafts.length}/{receiptDrafts.length} selected)
                    </span>
                    <button
                      type="button"
                      data-testid="grocy-ai-receipt-apply"
                      disabled={selectedReceiptDrafts.length === 0}
                      onClick={() => {
                        onApplyReceiptDrafts(selectedReceiptDrafts);
                        setReceiptAppliedNotice(
                          `Added ${selectedReceiptDrafts.length} item(s) straight into Grocy Stock.`,
                        );
                        setReceiptDrafts([]);
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                    >
                      <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Add to Stock ({selectedReceiptDrafts.length})</span>
                    </button>
                  </div>

                  <ul className="space-y-2">
                    {receiptDrafts.map((draft) => (
                      <li
                        key={draft.id}
                        className="rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex cursor-pointer items-center gap-2 font-semibold">
                            <input
                              type="checkbox"
                              checked={draft.selected}
                              onChange={(e) =>
                                setReceiptDrafts((prev) =>
                                  prev.map((d) =>
                                    d.id === draft.id ? { ...d, selected: e.target.checked } : d,
                                  ),
                                )
                              }
                            />
                            <span>{draft.productName}</span>
                          </label>
                          <span className="font-mono text-[var(--grocy-muted)]">
                            {state.settings.currencySymbol}
                            {draft.price.toFixed(2)}
                          </span>
                        </div>
                        <div className="mt-1.5 grid grid-cols-3 gap-2">
                          <input
                            type="number"
                            step="any"
                            min="0.01"
                            aria-label={`Amount for ${draft.productName}`}
                            value={draft.amount}
                            onChange={(e) =>
                              setReceiptDrafts((prev) =>
                                prev.map((d) =>
                                  d.id === draft.id
                                    ? { ...d, amount: Math.max(0.1, Number.parseFloat(e.target.value) || 1) }
                                    : d,
                                ),
                              )
                            }
                            className="rounded border border-[var(--grocy-border)] bg-transparent px-2 py-1"
                          />
                          <input
                            type="text"
                            aria-label={`Best before for ${draft.productName}`}
                            value={draft.bestBeforeDate}
                            onChange={(e) =>
                              setReceiptDrafts((prev) =>
                                prev.map((d) =>
                                  d.id === draft.id ? { ...d, bestBeforeDate: e.target.value } : d,
                                ),
                              )
                            }
                            className="rounded border border-[var(--grocy-border)] bg-transparent px-2 py-1 font-mono"
                          />
                          <select
                            aria-label={`Location for ${draft.productName}`}
                            value={draft.locationId}
                            onChange={(e) =>
                              setReceiptDrafts((prev) =>
                                prev.map((d) =>
                                  d.id === draft.id ? { ...d, locationId: e.target.value } : d,
                                ),
                              )
                            }
                            className="rounded border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-2 py-1"
                          >
                            {state.locations.map((loc) => (
                              <option key={loc.id} value={loc.id}>
                                {loc.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Smart Restock Shopping List */}
          {tab === 'restock' && (
            <div className="space-y-3.5">
              <div>
                <label htmlFor="grocy-restock-goal" className="mb-1 block text-xs font-semibold text-[var(--grocy-muted)]">
                  Restock goal / household context
                </label>
                <input
                  id="grocy-restock-goal"
                  type="text"
                  data-testid="grocy-ai-restock-goal"
                  value={restockGoal}
                  onChange={(e) => setRestockGoal(e.target.value)}
                  className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-2 text-sm"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="grocy-ai-restock-run"
                  disabled={anyBusy}
                  onClick={handleRunRestock}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--grocy-brand)] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[var(--grocy-brand-hover)] disabled:opacity-50"
                >
                  <ShoppingBasket className="h-4 w-4" aria-hidden="true" />
                  <span>{restockBusy ? 'Building restock list...' : 'Generate Smart Restock'}</span>
                </button>
                {restockBusy && (
                  <button
                    type="button"
                    data-testid="grocy-ai-stop-btn"
                    onClick={stopActive}
                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700"
                  >
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Stop</span>
                  </button>
                )}
              </div>

              {restockBusy && restockRaw && (
                <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-canvas)] p-3 font-mono text-xs">
                  {restockRaw}
                </pre>
              )}

              {restockAppliedNotice && (
                <div role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
                  {restockAppliedNotice}
                </div>
              )}

              {restockItems.length > 0 && (
                <div className="space-y-2.5 rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-canvas)] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">
                      AI Restock Recommendations ({selectedRestockItems.length}/{restockItems.length})
                    </span>
                    <button
                      type="button"
                      data-testid="grocy-ai-restock-apply"
                      disabled={selectedRestockItems.length === 0}
                      onClick={() => {
                        onAddMissingToShopping(
                          selectedRestockItems.map((item) => ({
                            name: item.name,
                            amount: item.amount,
                            unit: item.unit,
                            note: item.reason,
                          })),
                        );
                        setRestockAppliedNotice(
                          `Added ${selectedRestockItems.length} item(s) to your Grocy Shopping List.`,
                        );
                        setRestockItems([]);
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Add to Shopping List</span>
                    </button>
                  </div>

                  <ul className="space-y-2">
                    {restockItems.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-start justify-between gap-2 rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] p-2.5 text-xs"
                      >
                        <label className="flex cursor-pointer items-start gap-2">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) =>
                              setRestockItems((prev) =>
                                prev.map((r) =>
                                  r.id === item.id ? { ...r, selected: e.target.checked } : r,
                                ),
                              )
                            }
                            className="mt-0.5"
                          />
                          <div>
                            <div className="font-semibold">
                              {item.name} — {item.amount} {item.unit}
                            </div>
                            <div className="text-[var(--grocy-muted)]">{item.reason}</div>
                          </div>
                        </label>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            item.priority === 'high'
                              ? 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200'
                              : item.priority === 'low'
                                ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                                : 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100'
                          }`}
                        >
                          {item.priority}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import {
  Download,
  Edit3,
  Plus,
  RotateCcw,
  Snowflake,
  Trash2,
  Upload,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { QUANTITY_UNITS } from '../grocy/starterData';
import { createId } from '../grocy/stockMath';
import { exportGrocyBackupJson, parseGrocyBackupJson } from '../grocy/storage';
import type {
  GrocyState,
  Product,
  ProductDueType,
  StorageLocation,
} from '../grocy/types';

export interface MasterDataViewProps {
  readonly state: GrocyState;
  readonly onSaveProduct: (product: Product) => void;
  readonly onDeleteProduct: (productId: string) => void;
  readonly onAddLocation: (location: StorageLocation) => void;
  readonly onImportBackup: (state: GrocyState) => void;
  readonly onResetDemo: () => void;
}

export function MasterDataView({
  state,
  onSaveProduct,
  onDeleteProduct,
  onAddLocation,
  onImportBackup,
  onResetDemo,
}: MasterDataViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupId, setGroupId] = useState(state.productGroups[0]?.id ?? 'grp-pantry');
  const [defaultLocationId, setDefaultLocationId] = useState(
    state.locations[0]?.id ?? 'loc-fridge',
  );
  const [unit, setUnit] = useState<string>('Piece');
  const [minStock, setMinStock] = useState('0');
  const [defaultDays, setDefaultDays] = useState('14');
  const [dueType, setDueType] = useState<ProductDueType>('best_before');
  const [lastPrice, setLastPrice] = useState('0');
  const [barcode, setBarcode] = useState('');

  const [locName, setLocName] = useState('');
  const [locDesc, setLocDesc] = useState('');
  const [locIsFreezer, setLocIsFreezer] = useState(false);

  const [backupNotice, setBackupNotice] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setGroupId(state.productGroups[0]?.id ?? 'grp-pantry');
    setDefaultLocationId(state.locations[0]?.id ?? 'loc-fridge');
    setUnit('Piece');
    setMinStock('0');
    setDefaultDays('14');
    setDueType('best_before');
    setLastPrice('0');
    setBarcode('');
  };

  const loadForEdit = (product: Product) => {
    setEditingId(product.id);
    setName(product.name);
    setDescription(product.description);
    setGroupId(product.productGroupId);
    setDefaultLocationId(product.defaultLocationId);
    setUnit(product.unit);
    setMinStock(String(product.minStockAmount));
    setDefaultDays(String(product.defaultBestBeforeDays));
    setDueType(product.dueType);
    setLastPrice(String(product.lastUnitPrice));
    setBarcode(product.barcode);
  };

  const handleSaveProduct = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = name.trim();
    if (!cleaned) return;
    onSaveProduct({
      id: editingId ?? createId('prod'),
      name: cleaned,
      description: description.trim(),
      productGroupId: groupId,
      defaultLocationId,
      unit,
      minStockAmount: Math.max(0, Number.parseFloat(minStock) || 0),
      defaultBestBeforeDays: Number.parseInt(defaultDays, 10) || 14,
      dueType,
      caloriesPerUnit: 0,
      lastUnitPrice: Math.max(0, Number.parseFloat(lastPrice) || 0),
      barcode: barcode.trim(),
      treatOpenedAsOutOfStock: false,
    });
    resetForm();
  };

  const handleAddLocation = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = locName.trim();
    if (!cleaned) return;
    onAddLocation({
      id: createId('loc'),
      name: cleaned,
      description: locDesc.trim(),
      isFreezer: locIsFreezer,
    });
    setLocName('');
    setLocDesc('');
    setLocIsFreezer(false);
  };

  const handleExport = () => {
    const json = exportGrocyBackupJson(state);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `grocy-pantry-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setBackupNotice('Exported local Grocy backup JSON.');
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const restored = parseGrocyBackupJson(text);
      onImportBackup(restored);
      setBackupNotice(`Restored ${restored.products.length} products and ${restored.stockEntries.length} stock batches.`);
    } catch (error) {
      setBackupNotice(error instanceof Error ? error.message : 'Unable to parse backup JSON.');
    }
  };

  const groupNameById = new Map(state.productGroups.map((g) => [g.id, g.name]));
  const locationNameById = new Map(state.locations.map((l) => [l.id, l.name]));

  return (
    <section data-testid="grocy-master-view" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Master data</h1>
          <p className="text-sm text-[var(--grocy-muted)]">
            Configure products, default shelf lives, minimum stock amounts, storage locations, and local JSON backups.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="grocy-export-backup-btn"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-3 py-1.5 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/10"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-3 py-1.5 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/10"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>Import JSON</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            data-testid="grocy-reset-demo-btn"
            onClick={() => {
              onResetDemo();
              setBackupNotice('Reset pantry to starter household dataset.');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 px-3 py-1.5 text-sm font-medium text-amber-800 hover:bg-amber-50 dark:text-amber-200 dark:hover:bg-amber-950/50"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Reset starter pantry</span>
          </button>
        </div>
      </div>

      {backupNotice && (
        <div role="status" className="rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-3.5 py-2 text-sm">
          {backupNotice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Product Master Form */}
        <form
          onSubmit={handleSaveProduct}
          className="space-y-3 rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-surface)] p-4 lg:col-span-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">
              {editingId ? 'Edit product' : 'Add product'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-medium text-[var(--grocy-brand)] underline"
              >
                Cancel edit
              </button>
            )}
          </div>

          <div>
            <label htmlFor="prod-name" className="mb-1 block text-xs font-semibold text-[var(--grocy-muted)]">
              Product name
            </label>
            <input
              id="prod-name"
              type="text"
              required
              data-testid="grocy-product-name-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Oat Milk"
              className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-1.5 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="prod-group" className="mb-1 block text-xs font-semibold text-[var(--grocy-muted)]">
                Product group
              </label>
              <select
                id="prod-group"
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="w-full rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-2.5 py-1.5 text-sm"
              >
                {state.productGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="prod-loc" className="mb-1 block text-xs font-semibold text-[var(--grocy-muted)]">
                Default location
              </label>
              <select
                id="prod-loc"
                value={defaultLocationId}
                onChange={(e) => setDefaultLocationId(e.target.value)}
                className="w-full rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-2.5 py-1.5 text-sm"
              >
                {state.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label htmlFor="prod-unit" className="mb-1 block text-xs font-semibold text-[var(--grocy-muted)]">
                Stock unit
              </label>
              <select
                id="prod-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-2 py-1.5 text-sm"
              >
                {QUANTITY_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="prod-min" className="mb-1 block text-xs font-semibold text-[var(--grocy-muted)]">
                Min. stock
              </label>
              <input
                id="prod-min"
                type="number"
                min="0"
                step="0.5"
                data-testid="grocy-product-minstock-input"
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="prod-days" className="mb-1 block text-xs font-semibold text-[var(--grocy-muted)]">
                Default days
              </label>
              <input
                id="prod-days"
                type="number"
                value={defaultDays}
                onChange={(e) => setDefaultDays(e.target.value)}
                className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-2.5 py-1.5 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label htmlFor="prod-due-type" className="mb-1 block text-xs font-semibold text-[var(--grocy-muted)]">
                Due type
              </label>
              <select
                id="prod-due-type"
                value={dueType}
                onChange={(e) => setDueType(e.target.value as ProductDueType)}
                className="w-full rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-2 py-1.5 text-sm"
              >
                <option value="best_before">Best before</option>
                <option value="expiration">Expiration</option>
              </select>
            </div>
            <div>
              <label htmlFor="prod-price" className="mb-1 block text-xs font-semibold text-[var(--grocy-muted)]">
                Unit price
              </label>
              <input
                id="prod-price"
                type="number"
                step="0.01"
                min="0"
                value={lastPrice}
                onChange={(e) => setLastPrice(e.target.value)}
                className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="prod-barcode" className="mb-1 block text-xs font-semibold text-[var(--grocy-muted)]">
                Barcode
              </label>
              <input
                id="prod-barcode"
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-2.5 py-1.5 font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label htmlFor="prod-desc" className="mb-1 block text-xs font-semibold text-[var(--grocy-muted)]">
              Description
            </label>
            <input
              id="prod-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional product notes"
              className="w-full rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-1.5 text-sm"
            />
          </div>

          <button
            type="submit"
            data-testid="grocy-product-save-btn"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--grocy-brand)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--grocy-brand-hover)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{editingId ? 'Save changes' : 'Create product'}</span>
          </button>
        </form>

        {/* Product List Table */}
        <div className="overflow-x-auto rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-surface)] lg:col-span-7">
          <div className="border-b border-[var(--grocy-border)] px-4 py-2.5">
            <h2 className="text-base font-bold">Products ({state.products.length})</h2>
          </div>
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--grocy-border)] text-xs font-semibold uppercase text-[var(--grocy-muted)]">
                <th className="px-3.5 py-2">Product</th>
                <th className="px-3.5 py-2">Location</th>
                <th className="px-3.5 py-2">Min. stock</th>
                <th className="px-3.5 py-2">Shelf life</th>
                <th className="px-3.5 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--grocy-border)]">
              {state.products.map((product) => (
                <tr key={product.id} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                  <td className="px-3.5 py-2">
                    <div className="font-medium">{product.name}</div>
                    <div className="text-xs text-[var(--grocy-muted)]">
                      {groupNameById.get(product.productGroupId)} · {product.unit}
                    </div>
                  </td>
                  <td className="px-3.5 py-2 text-xs">
                    {locationNameById.get(product.defaultLocationId)}
                  </td>
                  <td className="px-3.5 py-2 font-mono text-xs">
                    {product.minStockAmount} {product.unit}
                  </td>
                  <td className="px-3.5 py-2 text-xs">
                    {product.defaultBestBeforeDays}d ({product.dueType === 'expiration' ? 'Exp' : 'BBD'})
                  </td>
                  <td className="whitespace-nowrap px-3.5 py-2 text-right">
                    <button
                      type="button"
                      aria-label={`Edit ${product.name}`}
                      onClick={() => loadForEdit(product)}
                      className="mr-1 inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--grocy-muted)] hover:bg-black/5 hover:text-[var(--grocy-text)] dark:hover:bg-white/10"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${product.name}`}
                      onClick={() => onDeleteProduct(product.id)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--grocy-muted)] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Locations Manager */}
      <div className="rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-surface)] p-4">
        <h2 className="mb-3 text-base font-bold">Storage locations ({state.locations.length})</h2>
        <div className="mb-4 flex flex-wrap gap-2">
          {state.locations.map((loc) => (
            <div
              key={loc.id}
              className="flex items-center gap-2 rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-canvas)] px-3 py-1.5 text-sm"
            >
              {loc.isFreezer && <Snowflake className="h-3.5 w-3.5 text-sky-500" aria-hidden="true" />}
              <span className="font-semibold">{loc.name}</span>
              {loc.description && (
                <span className="text-xs text-[var(--grocy-muted)]">— {loc.description}</span>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={handleAddLocation} className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            data-testid="grocy-location-name-input"
            value={locName}
            onChange={(e) => setLocName(e.target.value)}
            placeholder="New location (e.g. Spice Rack, Cellar)"
            aria-label="New location name"
            className="rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-1.5 text-sm"
          />
          <input
            type="text"
            value={locDesc}
            onChange={(e) => setLocDesc(e.target.value)}
            placeholder="Description"
            aria-label="Location description"
            className="rounded-lg border border-[var(--grocy-border)] bg-transparent px-3 py-1.5 text-sm"
          />
          <label className="flex cursor-pointer items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              checked={locIsFreezer}
              onChange={(e) => setLocIsFreezer(e.target.checked)}
              className="h-4 w-4"
            />
            <span>Freezer</span>
          </label>
          <button
            type="submit"
            data-testid="grocy-location-save-btn"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--grocy-brand)] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[var(--grocy-brand-hover)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add location</span>
          </button>
        </form>
      </div>
    </section>
  );
}

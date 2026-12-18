import { createStarterGrocyState } from './starterData';
import type { GrocyState } from './types';

export const GROCY_STORAGE_KEY = 'grocy.nimi.state.v1';

type StateListener = (state: GrocyState) => void;
const listeners = new Set<StateListener>();

export function subscribeGrocyState(listener: StateListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function isGrocyStateShape(value: unknown): value is GrocyState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    record.version === 1
    && Array.isArray(record.locations)
    && Array.isArray(record.productGroups)
    && Array.isArray(record.products)
    && Array.isArray(record.stockEntries)
    && Array.isArray(record.stockJournal)
    && Array.isArray(record.shoppingLists)
    && Array.isArray(record.shoppingListItems)
    && Array.isArray(record.chores)
    && Array.isArray(record.batteries)
    && Boolean(record.settings && typeof record.settings === 'object')
  );
}

export function loadGrocyState(): GrocyState {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createStarterGrocyState();
    }
    const raw = window.localStorage.getItem(GROCY_STORAGE_KEY);
    if (!raw) {
      const initial = createStarterGrocyState();
      window.localStorage.setItem(GROCY_STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (isGrocyStateShape(parsed)) {
      return parsed;
    }
  } catch {
    // Fall back to fresh starter pantry state if storage is unavailable or corrupted.
  }
  return createStarterGrocyState();
}

export function saveGrocyState(state: GrocyState): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(GROCY_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Best-effort persistence when storage quota is exceeded.
  }
  for (const listener of listeners) {
    try {
      listener(state);
    } catch {
      // Isolate listener errors.
    }
  }
}

export function resetGrocyState(): GrocyState {
  const fresh = createStarterGrocyState();
  saveGrocyState(fresh);
  return fresh;
}

export function exportGrocyBackupJson(state: GrocyState): string {
  return JSON.stringify(state, null, 2);
}

export function parseGrocyBackupJson(rawJson: string): GrocyState {
  const parsed = JSON.parse(rawJson) as unknown;
  if (!isGrocyStateShape(parsed)) {
    throw new Error('Invalid Grocy backup JSON structure.');
  }
  return parsed;
}

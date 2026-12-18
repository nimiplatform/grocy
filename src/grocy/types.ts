export type ProductDueType = 'best_before' | 'expiration';

export type DueStatus = 'expired' | 'overdue' | 'due-soon' | 'fresh' | 'never';

export type ScheduleStatus = 'overdue' | 'due-today' | 'due-soon' | 'ok';

export type StockTransactionType = 'purchase' | 'consume' | 'open' | 'transfer' | 'spoil';

export type ShoppingItemSource = 'manual' | 'auto-min-stock' | 'overdue-restock' | 'ai-restock' | 'integration';

export type ChorePeriodType = 'daily' | 'weekly' | 'monthly' | 'interval_days';

export interface StorageLocation {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly isFreezer: boolean;
}

export interface ProductGroup {
  readonly id: string;
  readonly name: string;
}

export interface Product {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly productGroupId: string;
  readonly defaultLocationId: string;
  readonly unit: string;
  readonly minStockAmount: number;
  readonly defaultBestBeforeDays: number;
  readonly dueType: ProductDueType;
  readonly caloriesPerUnit: number;
  readonly lastUnitPrice: number;
  readonly barcode: string;
  readonly treatOpenedAsOutOfStock: boolean;
}

export interface StockEntry {
  readonly id: string;
  readonly productId: string;
  readonly locationId: string;
  readonly amount: number;
  readonly bestBeforeDate: string; // ISO YYYY-MM-DD or 2999-12-31
  readonly purchasedDate: string; // ISO YYYY-MM-DD
  readonly price: number; // unit price
  readonly store: string;
  readonly opened: boolean;
  readonly openedDate: string | null;
  readonly note: string;
}

export interface StockJournalEntry {
  readonly id: string;
  readonly timestamp: string; // ISO timestamp
  readonly productId: string;
  readonly productName: string;
  readonly transactionType: StockTransactionType;
  readonly amount: number;
  readonly unit: string;
  readonly locationId: string;
  readonly toLocationId?: string;
  readonly note: string;
}

export interface ShoppingList {
  readonly id: string;
  readonly name: string;
}

export interface ShoppingListItem {
  readonly id: string;
  readonly listId: string;
  readonly productId: string | null;
  readonly name: string;
  readonly amount: number;
  readonly unit: string;
  readonly note: string;
  readonly done: boolean;
  readonly source: ShoppingItemSource;
  readonly addedAt: string;
}

export interface Chore {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly periodType: ChorePeriodType;
  readonly periodDays: number;
  readonly assignedTo: string;
  readonly lastTrackedAt: string | null;
  readonly nextEstimatedExecution: string; // ISO YYYY-MM-DD
}

export interface Battery {
  readonly id: string;
  readonly name: string;
  readonly usedIn: string;
  readonly chargeIntervalDays: number;
  readonly lastChargedAt: string | null;
  readonly nextPlannedCharge: string; // ISO YYYY-MM-DD
}

export interface GrocySettings {
  readonly dueSoonDays: number;
  readonly choreDueSoonDays: number;
  readonly batteryDueSoonDays: number;
  readonly autoAddBelowMinStock: boolean;
  readonly currencySymbol: string;
  readonly themePreference: 'auto' | 'light' | 'dark';
}

export interface GrocyState {
  readonly version: 1;
  readonly locations: readonly StorageLocation[];
  readonly productGroups: readonly ProductGroup[];
  readonly products: readonly Product[];
  readonly stockEntries: readonly StockEntry[];
  readonly stockJournal: readonly StockJournalEntry[];
  readonly shoppingLists: readonly ShoppingList[];
  readonly shoppingListItems: readonly ShoppingListItem[];
  readonly chores: readonly Chore[];
  readonly batteries: readonly Battery[];
  readonly settings: GrocySettings;
}

export interface StockOverviewRow {
  readonly product: Product;
  readonly groupName: string;
  readonly defaultLocationName: string;
  readonly locationsInStock: readonly string[];
  readonly entries: readonly StockEntry[];
  readonly totalAmount: number;
  readonly openedAmount: number;
  readonly unopenedAmount: number;
  readonly effectiveAmount: number;
  readonly nextDueDate: string | null;
  readonly daysUntilDue: number | null;
  readonly dueStatus: DueStatus;
  readonly isBelowMinStock: boolean;
  readonly missingAmount: number;
  readonly estimatedValue: number;
  readonly lastPurchasedDate: string | null;
}

export interface StockSummaryMetrics {
  readonly inStockProductCount: number;
  readonly totalEntries: number;
  readonly expiredCount: number;
  readonly overdueCount: number;
  readonly dueSoonCount: number;
  readonly belowMinStockCount: number;
  readonly totalValue: number;
}

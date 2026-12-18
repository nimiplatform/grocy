import {
  ArrowLeftRight,
  BatteryCharging,
  Database,
  Moon,
  Package,
  ShoppingCart,
  Sparkles,
  Sun,
  Monitor,
} from 'lucide-react';
import type { GrocySettings } from '../grocy/types';

export type GrocyTab = 'stock' | 'operations' | 'shopping' | 'chores' | 'master';

export interface TopNavProps {
  readonly activeTab: GrocyTab;
  readonly onSelectTab: (tab: GrocyTab) => void;
  readonly urgentStockCount: number;
  readonly shoppingRemainingCount: number;
  readonly urgentMaintenanceCount: number;
  readonly themePreference: GrocySettings['themePreference'];
  readonly onCycleTheme: () => void;
  readonly onOpenAiKitchen: () => void;
}

export function TopNav({
  activeTab,
  onSelectTab,
  urgentStockCount,
  shoppingRemainingCount,
  urgentMaintenanceCount,
  themePreference,
  onCycleTheme,
  onOpenAiKitchen,
}: TopNavProps) {
  const navItems: ReadonlyArray<{
    readonly id: GrocyTab;
    readonly label: string;
    readonly testId: string;
    readonly icon: typeof Package;
    readonly badge?: number;
    readonly badgeTone?: 'danger' | 'info' | 'warning';
  }> = [
    {
      id: 'stock',
      label: 'Stock Overview',
      testId: 'grocy-nav-stock',
      icon: Package,
      badge: urgentStockCount > 0 ? urgentStockCount : undefined,
      badgeTone: 'warning',
    },
    {
      id: 'operations',
      label: 'Purchase / Move',
      testId: 'grocy-nav-operations',
      icon: ArrowLeftRight,
    },
    {
      id: 'shopping',
      label: 'Shopping List',
      testId: 'grocy-nav-shopping',
      icon: ShoppingCart,
      badge: shoppingRemainingCount > 0 ? shoppingRemainingCount : undefined,
      badgeTone: 'info',
    },
    {
      id: 'chores',
      label: 'Chores & Batteries',
      testId: 'grocy-nav-chores',
      icon: BatteryCharging,
      badge: urgentMaintenanceCount > 0 ? urgentMaintenanceCount : undefined,
      badgeTone: 'danger',
    },
    {
      id: 'master',
      label: 'Master Data',
      testId: 'grocy-nav-master',
      icon: Database,
    },
  ];

  const ThemeIcon =
    themePreference === 'dark' ? Moon : themePreference === 'light' ? Sun : Monitor;
  const themeLabel =
    themePreference === 'dark'
      ? 'Dark theme'
      : themePreference === 'light'
        ? 'Light theme'
        : 'System theme';

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--grocy-border)] bg-[var(--grocy-surface)]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onSelectTab('stock')}
            className="flex items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--grocy-brand)]"
          >
            <img
              src="./grocy-logo.svg"
              alt="Grocy"
              className="h-7 w-auto select-none"
            />
            <span className="hidden border-l border-[var(--grocy-border)] pl-2.5 text-xs font-medium text-[var(--grocy-muted)] lg:inline">
              ERP Beyond Your Fridge
            </span>
          </button>
        </div>

        <nav aria-label="Primary Grocy sections" className="order-3 flex w-full items-center gap-1 overflow-x-auto pb-0.5 md:order-2 md:w-auto md:pb-0">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[var(--grocy-brand)] text-white shadow-xs'
                    : 'text-[var(--grocy-text)] hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span
                    className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
                      active
                        ? 'bg-white/25 text-white'
                        : item.badgeTone === 'danger'
                          ? 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200'
                          : item.badgeTone === 'warning'
                            ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200'
                            : 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="order-2 flex items-center gap-2 md:order-3">
          <button
            type="button"
            data-testid="grocy-theme-toggle"
            onClick={onCycleTheme}
            title={`Switch color scheme (${themeLabel})`}
            aria-label={`Color scheme: ${themeLabel}. Click to cycle.`}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--grocy-border)] text-[var(--grocy-muted)] transition-colors hover:bg-black/5 hover:text-[var(--grocy-text)] dark:hover:bg-white/10"
          >
            <ThemeIcon className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="grocy-open-ai-kitchen"
            onClick={onOpenAiKitchen}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#337ab7]/40 bg-[#337ab7]/10 px-3 py-1.5 text-sm font-semibold text-[#235a8a] transition-colors hover:bg-[#337ab7]/20 dark:border-[#5ca4e0]/40 dark:bg-[#5ca4e0]/15 dark:text-[#8cc4f4] dark:hover:bg-[#5ca4e0]/25"
          >
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>AI Kitchen</span>
          </button>
        </div>
      </div>
    </header>
  );
}

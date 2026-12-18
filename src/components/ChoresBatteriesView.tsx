import {
  BatteryCharging,
  CheckCircle2,
  ClipboardCheck,
  Plus,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import {
  addDaysToIso,
  classifyScheduleStatus,
  computeNextChoreDate,
  createId,
  diffDaysIso,
  formatRelativeDueLabel,
  getTodayIso,
} from '../grocy/stockMath';
import type {
  Battery,
  Chore,
  ChorePeriodType,
  GrocyState,
  ScheduleStatus,
} from '../grocy/types';

export interface ChoresBatteriesViewProps {
  readonly state: GrocyState;
  readonly onTrackChore: (choreId: string) => void;
  readonly onAddChore: (chore: Chore) => void;
  readonly onDeleteChore: (choreId: string) => void;
  readonly onTrackBattery: (batteryId: string) => void;
  readonly onAddBattery: (battery: Battery) => void;
  readonly onDeleteBattery: (batteryId: string) => void;
}

function scheduleBadgeClasses(status: ScheduleStatus): string {
  if (status === 'overdue') {
    return 'bg-red-200/80 text-red-900 dark:bg-red-900/70 dark:text-red-100';
  }
  if (status === 'due-today') {
    return 'bg-blue-200/80 text-blue-900 dark:bg-blue-900/70 dark:text-blue-100';
  }
  if (status === 'due-soon') {
    return 'bg-amber-200/80 text-amber-950 dark:bg-amber-900/70 dark:text-amber-100';
  }
  return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200';
}

function scheduleStatusLabel(status: ScheduleStatus): string {
  if (status === 'overdue') return 'Overdue';
  if (status === 'due-today') return 'Due today';
  if (status === 'due-soon') return 'Due soon';
  return 'On schedule';
}

export function ChoresBatteriesView({
  state,
  onTrackChore,
  onAddChore,
  onDeleteChore,
  onTrackBattery,
  onAddBattery,
  onDeleteBattery,
}: ChoresBatteriesViewProps) {
  const todayIso = getTodayIso();
  const [choreName, setChoreName] = useState('');
  const [chorePeriod, setChorePeriod] = useState<ChorePeriodType>('weekly');
  const [choreDays, setChoreDays] = useState('7');

  const [batteryName, setBatteryName] = useState('');
  const [batteryUsedIn, setBatteryUsedIn] = useState('');
  const [batteryInterval, setBatteryInterval] = useState('60');

  const sortedChores = [...state.chores].sort((a, b) =>
    a.nextEstimatedExecution.localeCompare(b.nextEstimatedExecution),
  );
  const sortedBatteries = [...state.batteries].sort((a, b) =>
    a.nextPlannedCharge.localeCompare(b.nextPlannedCharge),
  );

  const choreStats = {
    overdue: sortedChores.filter(
      (c) => classifyScheduleStatus(c.nextEstimatedExecution, state.settings.choreDueSoonDays, todayIso) === 'overdue',
    ).length,
    dueToday: sortedChores.filter(
      (c) => classifyScheduleStatus(c.nextEstimatedExecution, state.settings.choreDueSoonDays, todayIso) === 'due-today',
    ).length,
    dueSoon: sortedChores.filter(
      (c) => classifyScheduleStatus(c.nextEstimatedExecution, state.settings.choreDueSoonDays, todayIso) === 'due-soon',
    ).length,
  };

  const batteryStats = {
    overdue: sortedBatteries.filter(
      (b) => classifyScheduleStatus(b.nextPlannedCharge, state.settings.batteryDueSoonDays, todayIso) === 'overdue',
    ).length,
    dueToday: sortedBatteries.filter(
      (b) => classifyScheduleStatus(b.nextPlannedCharge, state.settings.batteryDueSoonDays, todayIso) === 'due-today',
    ).length,
    dueSoon: sortedBatteries.filter(
      (b) => classifyScheduleStatus(b.nextPlannedCharge, state.settings.batteryDueSoonDays, todayIso) === 'due-soon',
    ).length,
  };

  const handleAddChore = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = choreName.trim();
    if (!cleaned) return;
    const days = Math.max(1, Number.parseInt(choreDays, 10) || 7);
    onAddChore({
      id: createId('chore'),
      name: cleaned,
      description: '',
      periodType: chorePeriod,
      periodDays: days,
      assignedTo: 'Household',
      lastTrackedAt: null,
      nextEstimatedExecution: computeNextChoreDate(chorePeriod, days, todayIso),
    });
    setChoreName('');
  };

  const handleAddBattery = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = batteryName.trim();
    if (!cleaned) return;
    const interval = Math.max(1, Number.parseInt(batteryInterval, 10) || 60);
    onAddBattery({
      id: createId('bat'),
      name: cleaned,
      usedIn: batteryUsedIn.trim() || 'Home',
      chargeIntervalDays: interval,
      lastChargedAt: todayIso,
      nextPlannedCharge: addDaysToIso(todayIso, interval),
    });
    setBatteryName('');
    setBatteryUsedIn('');
  };

  return (
    <section data-testid="grocy-chores-view" className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Chores & batteries</h1>
        <p className="text-sm text-[var(--grocy-muted)]">
          Quick-track recurring household chores and rechargeable battery charge cycles.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Chores Quick Tracker */}
        <div className="space-y-3 rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-[var(--grocy-brand)]" aria-hidden="true" />
              <h2 className="text-lg font-bold">Chores overview</h2>
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
              <span className="grocy-ribbon-expired rounded px-2 py-0.5">
                {choreStats.overdue} overdue
              </span>
              <span className="grocy-ribbon-missing rounded px-2 py-0.5">
                {choreStats.dueToday} today
              </span>
              <span className="grocy-ribbon-duesoon rounded px-2 py-0.5">
                {choreStats.dueSoon} soon
              </span>
            </div>
          </div>

          <ul className="divide-y divide-[var(--grocy-border)]">
            {sortedChores.map((chore) => {
              const status = classifyScheduleStatus(
                chore.nextEstimatedExecution,
                state.settings.choreDueSoonDays,
                todayIso,
              );
              const days = diffDaysIso(chore.nextEstimatedExecution, todayIso);
              return (
                <li
                  key={chore.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">{chore.name}</span>
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${scheduleBadgeClasses(status)}`}>
                        {scheduleStatusLabel(status)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--grocy-muted)]">
                      Next: <span className="font-mono">{chore.nextEstimatedExecution}</span> (
                      {formatRelativeDueLabel(days, chore.nextEstimatedExecution)}) · Last:{' '}
                      <span className="font-mono">{chore.lastTrackedAt ?? 'Never'}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`grocy-chore-track-${chore.id}`}
                      onClick={() => onTrackChore(chore.id)}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Track done</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete chore ${chore.name}`}
                      onClick={() => onDeleteChore(chore.id)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--grocy-muted)] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <form onSubmit={handleAddChore} className="grid grid-cols-1 gap-2 border-t border-[var(--grocy-border)] pt-3 sm:grid-cols-12">
            <input
              type="text"
              data-testid="grocy-chore-add-name"
              value={choreName}
              onChange={(e) => setChoreName(e.target.value)}
              placeholder="New recurring chore..."
              aria-label="New chore name"
              className="rounded-lg border border-[var(--grocy-border)] bg-transparent px-2.5 py-1.5 text-sm sm:col-span-5"
            />
            <select
              aria-label="Chore period"
              value={chorePeriod}
              onChange={(e) => setChorePeriod(e.target.value as ChorePeriodType)}
              className="rounded-lg border border-[var(--grocy-border)] bg-[var(--grocy-surface)] px-2 py-1.5 text-sm sm:col-span-3"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="interval_days">Every N days</option>
            </select>
            {chorePeriod === 'interval_days' && (
              <input
                type="number"
                min="1"
                value={choreDays}
                onChange={(e) => setChoreDays(e.target.value)}
                aria-label="Interval days"
                className="rounded-lg border border-[var(--grocy-border)] bg-transparent px-2 py-1.5 text-sm sm:col-span-2"
              />
            )}
            <button
              type="submit"
              data-testid="grocy-chore-add-submit"
              className={`inline-flex items-center justify-center gap-1 rounded-lg bg-[var(--grocy-brand)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--grocy-brand-hover)] ${
                chorePeriod === 'interval_days' ? 'sm:col-span-2' : 'sm:col-span-4'
              }`}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add chore</span>
            </button>
          </form>
        </div>

        {/* Batteries Quick Tracker */}
        <div className="space-y-3 rounded-xl border border-[var(--grocy-border)] bg-[var(--grocy-surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BatteryCharging className="h-5 w-5 text-[var(--grocy-brand)]" aria-hidden="true" />
              <h2 className="text-lg font-bold">Batteries overview</h2>
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
              <span className="grocy-ribbon-expired rounded px-2 py-0.5">
                {batteryStats.overdue} overdue
              </span>
              <span className="grocy-ribbon-missing rounded px-2 py-0.5">
                {batteryStats.dueToday} today
              </span>
              <span className="grocy-ribbon-duesoon rounded px-2 py-0.5">
                {batteryStats.dueSoon} soon
              </span>
            </div>
          </div>

          <ul className="divide-y divide-[var(--grocy-border)]">
            {sortedBatteries.map((battery) => {
              const status = classifyScheduleStatus(
                battery.nextPlannedCharge,
                state.settings.batteryDueSoonDays,
                todayIso,
              );
              const days = diffDaysIso(battery.nextPlannedCharge, todayIso);
              return (
                <li
                  key={battery.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">{battery.name}</span>
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${scheduleBadgeClasses(status)}`}>
                        {scheduleStatusLabel(status)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--grocy-muted)]">
                      Used in: {battery.usedIn} · Next charge:{' '}
                      <span className="font-mono">{battery.nextPlannedCharge}</span> (
                      {formatRelativeDueLabel(days, battery.nextPlannedCharge)}) · Every{' '}
                      {battery.chargeIntervalDays}d
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`grocy-battery-charge-${battery.id}`}
                      onClick={() => onTrackBattery(battery.id)}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <BatteryCharging className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Track charge</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete battery ${battery.name}`}
                      onClick={() => onDeleteBattery(battery.id)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--grocy-muted)] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <form onSubmit={handleAddBattery} className="grid grid-cols-1 gap-2 border-t border-[var(--grocy-border)] pt-3 sm:grid-cols-12">
            <input
              type="text"
              data-testid="grocy-battery-add-name"
              value={batteryName}
              onChange={(e) => setBatteryName(e.target.value)}
              placeholder="Battery / device name..."
              aria-label="Battery name"
              className="rounded-lg border border-[var(--grocy-border)] bg-transparent px-2.5 py-1.5 text-sm sm:col-span-4"
            />
            <input
              type="text"
              value={batteryUsedIn}
              onChange={(e) => setBatteryUsedIn(e.target.value)}
              placeholder="Used in..."
              aria-label="Used in location"
              className="rounded-lg border border-[var(--grocy-border)] bg-transparent px-2.5 py-1.5 text-sm sm:col-span-3"
            />
            <input
              type="number"
              min="1"
              value={batteryInterval}
              onChange={(e) => setBatteryInterval(e.target.value)}
              aria-label="Charge cycle days"
              title="Charge cycle interval (days)"
              className="rounded-lg border border-[var(--grocy-border)] bg-transparent px-2.5 py-1.5 text-sm sm:col-span-2"
            />
            <button
              type="submit"
              data-testid="grocy-battery-add-submit"
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-[var(--grocy-brand)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--grocy-brand-hover)] sm:col-span-3"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add battery</span>
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}

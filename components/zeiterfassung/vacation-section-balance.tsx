'use client';

import { Palmtree, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import type { OwnVacationOverview } from '@/lib/vacation/actions';
import { formatVacationDays } from '@/lib/vacation/balance';

function formatGermanNumber(value: number): string {
  return new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(value);
}

type OwnVacationBalanceSummaryProps = {
  overview: OwnVacationOverview | null;
  balance: OwnVacationOverview['balance'];
  setShowRequestDialog: (open: boolean) => void;
};

export function OwnVacationBalanceSummary({
  overview,
  balance,
  setShowRequestDialog,
}: OwnVacationBalanceSummaryProps) {
  // Non-null exactly when an entitlement is stored for the year.
  const entitlementDays = balance?.entitlementDays ?? null;
  // Approved days split at today: taken so far, and planned („verplant“) after today.
  const plannedDays = overview?.plannedDays ?? 0;
  const takenDays = Math.max(0, (balance?.takenDays ?? 0) - plannedDays);
  const percentageOf = (days: number) =>
    entitlementDays !== null && entitlementDays > 0
      ? Math.min(Math.round((days / entitlementDays) * 100), 100)
      : 0;
  const takenPercentage = percentageOf(takenDays);
  const plannedPercentage = Math.min(percentageOf(plannedDays), 100 - takenPercentage);

  return (
    <div className="flex items-start gap-4">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-muted">
        <Palmtree className="h-6 w-6 text-chart-1" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-medium">Urlaubsanspruch {overview?.year}</span>
          {balance && entitlementDays !== null ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              {formatGermanNumber(takenDays)} von {formatGermanNumber(entitlementDays)} Tagen genommen
              {plannedDays > 0 ? `, ${formatGermanNumber(plannedDays)} verplant` : ''}
            </span>
          ) : null}
        </div>

        {balance && entitlementDays !== null ? (
          <>
            <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-chart-1 transition-all" style={{ width: `${takenPercentage}%` }} />
              {/* Planned days are an outline beside the filled days that are taken. */}
              {plannedPercentage > 0 && (
                <div
                  className="h-full border-2 border-chart-1 bg-background transition-all"
                  style={{ width: `${plannedPercentage}%` }}
                />
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {balance.pendingDays > 0
                  ? `${formatVacationDays(balance.pendingDays)} angefragt`
                  : 'Keine offenen Anträge'}
              </span>
              <span className="font-semibold text-foreground tabular-nums">
                {formatVacationDays(balance.remainingDays ?? 0)}{' '}
                <span className="font-normal">Resturlaub</span>
              </span>
            </div>
          </>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">
            Kein Urlaubsanspruch hinterlegt. Der Anspruch wird vom Büro in den Beschäftigungs&shy;konditionen
            gepflegt; Anträge sind trotzdem möglich.
          </p>
        )}

        <div className="mt-3">
          <Button
            size="sm"
            className="gap-1.5"
            onClick={() => setShowRequestDialog(true)}
            disabled={!overview?.employeeRecordId}
          >
            <Plus className="size-3.5" />
            Urlaub beantragen
          </Button>
        </div>
      </div>
    </div>
  );
}

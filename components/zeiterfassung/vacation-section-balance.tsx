'use client';

import { KindIcon } from '@/components/ui/kind-icon';
import type { OwnVacationOverview } from '@/lib/vacation/actions';
import { formatVacationDays, formatVacationShare } from '@/lib/vacation/balance';
import { AbsencePanel, NewAbsenceButton } from './absence-section';
import { lazyVacationRequestDialog } from './own-absence-dialogs';
import { REQUEST_ERROR_MESSAGES } from './vacation-section-messages';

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
  const pending = overview?.requests.filter((request) => request.status === 'pending').length ?? 0;
  const hasRecord = !!overview?.employeeRecordId;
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
    <AbsencePanel icon={<KindIcon kind="vacation" />}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-semibold">Urlaubsanspruch {overview?.year}</span>
        {balance && entitlementDays !== null ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {formatVacationShare(takenDays, entitlementDays)} genommen
            {plannedDays > 0 ? `, ${plannedDays.toLocaleString('de-DE')} verplant` : ''}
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
                : pending > 0
                  ? `${pending} ${pending === 1 ? 'Antrag' : 'Anträge'} offen`
                  : 'Keine offenen Anträge'}
            </span>
            <span className="font-semibold text-foreground tabular-nums">
              {formatVacationDays(balance.remainingDays ?? 0)} <span className="font-normal">Resturlaub</span>
            </span>
          </div>
        </>
      ) : !hasRecord ? (
        <p className="mt-1 text-xs text-muted-foreground">{REQUEST_ERROR_MESSAGES.no_employee_record}</p>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">
          Kein Urlaubsanspruch hinterlegt. Der Anspruch wird vom Büro in den Beschäftigungs&shy;konditionen
          gepflegt; Anträge sind trotzdem möglich.
        </p>
      )}

      <NewAbsenceButton
        kind="vacation"
        onClick={() => setShowRequestDialog(true)}
        onIntent={lazyVacationRequestDialog.preload}
        disabled={!hasRecord}
      />
    </AbsencePanel>
  );
}

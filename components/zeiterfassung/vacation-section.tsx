'use client';

import { useState } from 'react';

import { StaleRegion } from '@/components/shared/stale-region';
import { SectionError } from '@/components/ui/section-error';
import {
  withdrawVacationRequest,
  type OwnVacationOverview,
  type VacationRequestListItem,
} from '@/lib/vacation/actions';
import { readInBackground } from '@/lib/data/background-read-client';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useLiveView, type LiveViewResult } from '@/hooks/use-live-view';
import { DAILY_TARGET_LIVE_TABLES } from '@/lib/personnel/targets';
import { AbsencePanelSkeleton, AbsenceSection } from './absence-section';
import { lazyVacationRequestDialog } from './own-absence-dialogs';
import { OwnVacationBalanceSummary } from './vacation-section-balance';
import { getVacationRequestErrorMessage } from './vacation-section-messages';
import { OwnVacationRequestList } from './vacation-section-request-list';

// Settle key for a request that has no row yet; request ids are UUIDs.
const NEW_REQUEST_ID = 'new';

export function VacationSection() {
  const [showRequestDialog, setShowRequestDialog] = useState(false);
  // Row-scoped pending for withdrawals and the settle window after the
  // request dialog closed; the header carries it for a brand-new request.
  const busy = useBusyIds();
  const [listError, setListError] = useState<string | null>(null);

  const view = useLiveView<OwnVacationOverview>({
    // The requests and every source of a daily target: a request counts the
    // targets of its days, and the conditions set the entitlement.
    tables: DAILY_TARGET_LIVE_TABLES,
    read: async ({ signal }): Promise<LiveViewResult<OwnVacationOverview>> => {
      const result = await readInBackground('own-vacation-overview', {}, signal);
      return result.success ? { ok: true, data: result.overview } : { ok: false };
    },
  });

  const overview = view.data ?? null;
  const isLoading = view.isLoading;
  // Keep last-known data on transient failure; only an initial load that
  // never produced data shows the error state.
  const loadFailed = !isLoading && overview === null;
  const refetch = view.refresh;

  const handleWithdraw = async (request: VacationRequestListItem) => {
    if (busy.isBusy(request.id)) return;
    setListError(null);
    await busy.run(request.id, async () => {
      const result = await withdrawVacationRequest({ requestId: request.id });
      if (!result.success) {
        setListError(
          getVacationRequestErrorMessage(result.error, 'Der Antrag konnte nicht zurückgezogen werden.'),
        );
      }
      await refetch();
    });
  };

  const balance = overview?.balance ?? null;
  const hasEntitlement = balance?.entitlementDays != null;

  return (
    <AbsenceSection title="Urlaub & Abwesenheit" withRequestPreview pending={busy.isBusy(NEW_REQUEST_ID)}>
      <StaleRegion stale={view.isStale} onRetry={view.replace}>
        {/* A failed first read is a failure with retry, never an empty panel. */}
        {loadFailed ? (
          <SectionError title="Die Urlaubsdaten konnten nicht geladen werden" onRetry={view.replace} />
        ) : isLoading ? (
          <AbsencePanelSkeleton kind="vacation" />
        ) : (
          <OwnVacationBalanceSummary
            overview={overview}
            balance={balance}
            setShowRequestDialog={setShowRequestDialog}
          />
        )}

        {overview && (overview.employeeRecordId || overview.requests.length > 0) && (
          <OwnVacationRequestList
            requests={overview.requests}
            busy={busy}
            handleWithdraw={handleWithdraw}
            listError={listError}
          />
        )}
      </StaleRegion>

      {showRequestDialog && (
        <lazyVacationRequestDialog.Dialog
          open
          hasEntitlement={hasEntitlement}
          onOpenChange={(_open, saved) => {
            setShowRequestDialog(false);
            if (saved) void busy.run(NEW_REQUEST_ID, refetch);
          }}
        />
      )}
    </AbsenceSection>
  );
}

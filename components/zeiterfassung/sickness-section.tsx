'use client';

import { KindIcon } from '@/components/ui/kind-icon';
import { StaleRegion } from '@/components/shared/stale-region';
import { useState } from 'react';

import { SectionError } from '@/components/ui/section-error';
import { cancelSicknessReport, type OwnSicknessOverview } from '@/lib/sickness/actions';
import { readInBackground } from '@/lib/data/background-read-client';
import { SICKNESS_ERROR_MESSAGES, type SicknessReport } from '@/lib/sickness/types';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useServerAction } from '@/hooks/use-server-action';
import { useLiveView, type LiveViewResult } from '@/hooks/use-live-view';
import { AbsencePanel, AbsencePanelSkeleton, AbsenceSection, NewAbsenceButton } from './absence-section';
import {
  lazySicknessCancelDialog,
  lazySicknessEndDialog,
  lazySicknessReportDialog,
} from './own-absence-dialogs';
import { OwnSicknessReportList } from './sickness-section-report-list';

// Settle key for a report that has no row yet; report ids are UUIDs.
const NEW_REPORT_ID = 'new';

export function SicknessSection() {
  const [showReportDialog, setShowReportDialog] = useState(false);
  const [endReport, setEndReport] = useState<SicknessReport | null>(null);
  const [cancelReport, setCancelReport] = useState<SicknessReport | null>(null);
  const { run: runCancel } = useServerAction(cancelSicknessReport);

  const view = useLiveView<OwnSicknessOverview>({
    tables: ['sickness_reports'],
    read: async ({ signal }): Promise<LiveViewResult<OwnSicknessOverview>> => {
      const result = await readInBackground('own-sickness-reports', {}, signal);
      return result.success ? { ok: true, data: result.overview } : { ok: false };
    },
  });

  const overview = view.data ?? null;
  const isLoading = view.isLoading;
  // Keep last-known data on transient failure; only an initial load that
  // never produced data shows the error state.
  const loadFailed = !isLoading && overview === null;
  // A dialog closes as soon as the server saved; the affected row (or the
  // section header for a new report) shows the settle spinner until the
  // authoritative read lands.
  const settling = useBusyIds();
  const settle = (id: string) => void settling.run(id, view.refresh);

  const reports = [
    ...(overview?.reports ?? []).filter((report) => report.status === 'reported'),
    ...(overview?.reports ?? []).filter((report) => report.status !== 'reported'),
  ];

  return (
    <AbsenceSection title="Krankmeldung" pending={settling.isBusy(NEW_REPORT_ID)}>
      <StaleRegion stale={view.isStale} onRetry={view.replace}>
        {/* A failed first read is a failure with retry, never an empty panel. */}
        {loadFailed ? (
          <SectionError title="Die Krankmeldungen konnten nicht geladen werden" onRetry={view.replace} />
        ) : isLoading ? (
          <AbsencePanelSkeleton kind="sickness" />
        ) : (
          <SicknessReportPanel
            hasRecord={!!overview?.employeeRecordId}
            onReport={() => setShowReportDialog(true)}
          />
        )}

        {reports.length > 0 && (
          <OwnSicknessReportList
            reports={reports}
            settling={settling}
            setEndReport={setEndReport}
            setCancelReport={setCancelReport}
          />
        )}
      </StaleRegion>

      {showReportDialog && (
        <lazySicknessReportDialog.Dialog
          open
          onOpenChange={(_open, saved) => {
            setShowReportDialog(false);
            if (saved) settle(NEW_REPORT_ID);
          }}
        />
      )}

      {endReport && (
        <lazySicknessEndDialog.Dialog
          open
          report={endReport}
          onOpenChange={(_open, saved) => {
            setEndReport(null);
            if (saved) settle(endReport.id);
          }}
        />
      )}

      {cancelReport && (
        <lazySicknessCancelDialog.Dialog
          open
          report={cancelReport}
          runCancel={runCancel}
          onOpenChange={(_open, saved) => {
            setCancelReport(null);
            if (saved) settle(cancelReport.id);
          }}
        />
      )}
    </AbsenceSection>
  );
}

function SicknessReportPanel({ hasRecord, onReport }: { hasRecord: boolean; onReport: () => void }) {
  return (
    <AbsencePanel icon={<KindIcon kind="sickness" />}>
      <p className="text-sm font-semibold">Krank oder verhindert?</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Melde deine Abwesenheit mit wenigen Angaben. Ein Enddatum kannst du später nachtragen.
      </p>
      <NewAbsenceButton
        kind="sickness"
        onClick={onReport}
        onIntent={lazySicknessReportDialog.preload}
        disabled={!hasRecord}
      />
      {!hasRecord && (
        <p className="mt-2 text-xs text-muted-foreground">{SICKNESS_ERROR_MESSAGES.no_employee_record}</p>
      )}
    </AbsencePanel>
  );
}

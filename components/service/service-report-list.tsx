'use client';

import { useRef, useState, type ReactElement } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import {
  MaintenanceCell,
  MaintenanceRows,
  MaintenanceSite,
  RecordText,
} from '@/components/service/maintenance-rows';
import { ServiceReportDeliveryDialog } from '@/components/service/service-report-delivery-dialog';
import { VISIT_COLUMNS } from '@/components/service/service-report-list-skeleton';
import { ListPagination } from '@/components/shared/list-pagination';
import { ListResultRow } from '@/components/shared/list-rows';
import { StaleRegion } from '@/components/shared/stale-region';
import { StatusPill } from '@/components/ui/badge';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import { SectionError } from '@/components/ui/section-error';
import { TableRow } from '@/components/ui/table';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useLiveView } from '@/hooks/use-live-view';
import { describeFailure } from '@werkflow/copy/action-messages';
import { readInBackground } from '@/lib/data/background-read-client';
import { getDocumentSignedUrl } from '@/lib/documents/actions';
import { isMaintenanceAccessRefusal } from '@/lib/maintenance/billing-types';
import { MAINTENANCE_SCOPE_OUTCOME_LABELS } from '@/lib/maintenance/types';
import { createServiceReport } from '@/lib/service-reports/actions';
import {
  SERVICE_REPORT_PAGE_PARAM,
  type CompletedVisit,
  type CompletedVisitPage,
} from '@/lib/service-reports/types';
import { formatGermanDate } from '@/lib/utils';

// „Abgeschlossene Wartungsbesuche“ on the Wartung page: each completed visit
// with „Servicebericht erstellen“, and once filed „Herunterladen“ and „Neu
// erstellen“, „Versenden“ opens its sends. A report reaches the visit job's
// documents, where the assigned employee downloads it too.

const REPORT_FAILURES: Readonly<Record<string, string>> = {
  service_report_stale:
    'Inzwischen wurde ein neuerer Servicebericht erstellt. Die Liste zeigt ihn jetzt; versuche es dort erneut.',
  service_report_visit_not_completed: 'Der Besuch ist nicht abgeschlossen. Lade die Seite neu.',
  maintenance_due_not_found: 'Den Besuch gibt es nicht mehr. Lade die Seite neu.',
  service_report_recipient_missing:
    'Der Auftrag hat keinen Kunden als Empfänger. Trage im Auftrag einen Auftraggeber ein.',
};

const visitPill = (visit: CompletedVisit): ReactElement => (
  <StatusPill domain="maintenanceOutcome" state={visit.outcome}>
    {MAINTENANCE_SCOPE_OUTCOME_LABELS[visit.outcome]}
  </StatusPill>
);

/** What the office does with a visit's report, held while its last action runs. */
function VisitActions({ visit, actions }: { visit: CompletedVisit; actions: ReportActions }): ReactElement {
  const report = visit.latestReport;
  const busy = actions.isBusy(visit.dueWorkId);
  return (
    <fieldset disabled={busy} className="flex min-w-0 flex-wrap items-center gap-2">
      {report ? (
        <>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => actions.download(visit, report.documentId)}
          >
            Herunterladen
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => actions.deliver(visit)}>
            Versenden
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => actions.create(visit)}>
            Neu erstellen
          </Button>
        </>
      ) : (
        <Button type="button" size="sm" variant="outline" onClick={() => actions.create(visit)}>
          Servicebericht erstellen
        </Button>
      )}
      <InlinePending active={busy} label="Servicebericht wird bearbeitet" />
    </fieldset>
  );
}

type VisitRowProps = { visit: CompletedVisit; actions: ReportActions };

function StackedVisit({ visit, actions }: VisitRowProps): ReactElement {
  return (
    <div data-testid="service-report-row">
      <ListResultRow
        title={formatGermanDate(visit.completedOn)}
        status={visitPill(visit)}
        meta={
          <div className="min-w-0 space-y-0.5 wrap-anywhere">
            <p>
              <RecordText>{`${visit.planNumber} · ${visit.equipmentNames.join(', ')}`}</RecordText>
            </p>
            <p>{visit.clientName}</p>
            <MaintenanceSite siteName={visit.siteName} jobNumber={visit.jobNumber} />
          </div>
        }
      />
      <div className="py-3.5 pt-0">
        <VisitActions visit={visit} actions={actions} />
      </div>
    </div>
  );
}

function VisitRow({ visit, actions }: VisitRowProps): ReactElement {
  return (
    <TableRow data-testid="service-report-row" className="text-action">
      <MaintenanceCell>
        <div className="text-sm font-semibold">{formatGermanDate(visit.completedOn)}</div>
        <div className="mt-1 flex">{visitPill(visit)}</div>
      </MaintenanceCell>
      <MaintenanceCell>
        <div className="whitespace-nowrap">{visit.planNumber}</div>
        <div className="text-xs text-muted-foreground">
          <RecordText>{visit.equipmentNames.join(', ')}</RecordText>
        </div>
      </MaintenanceCell>
      <MaintenanceCell>
        <div>{visit.clientName}</div>
        <div className="text-xs text-muted-foreground">
          <MaintenanceSite siteName={visit.siteName} jobNumber={visit.jobNumber} />
        </div>
      </MaintenanceCell>
      <MaintenanceCell>
        <VisitActions visit={visit} actions={actions} />
      </MaintenanceCell>
    </TableRow>
  );
}

/** Create and download, each pending on its row and answered by a banner. */
function useReportActions(refresh: () => Promise<void>, deliver: (visit: CompletedVisit) => void) {
  const busy = useBusyIds();
  const { showBanner } = useBanner();
  // An attempt whose answer was lost keeps its id, so the retry answers with the report it made.
  const attempts = useRef(new Map<string, string>());
  const create = (visit: CompletedVisit) =>
    void busy.run(visit.dueWorkId, async () => {
      // A kept attempt the list now shows as the latest report committed: a new click regenerates.
      const kept = attempts.current.get(visit.dueWorkId);
      const reportId = kept && kept !== visit.latestReport?.id ? kept : crypto.randomUUID();
      attempts.current.set(visit.dueWorkId, reportId);
      // A lost answer (the request failed in transit) is uncertain, like `unexpected_error`.
      const result = await createServiceReport({
        dueWorkId: visit.dueWorkId,
        reportId,
        replacesReportId: visit.latestReport?.id ?? null,
      }).catch(() => ({ success: false as const, error: 'unexpected_error' }));
      if (result.success || result.error !== 'unexpected_error') attempts.current.delete(visit.dueWorkId);
      await refresh();
      showBanner(
        result.success
          ? { variant: 'success', message: 'Servicebericht erstellt und beim Auftrag abgelegt.' }
          : {
              variant: 'error',
              message: describeFailure(
                result.error,
                REPORT_FAILURES,
                'Der Servicebericht konnte nicht erstellt werden. Versuche es erneut.',
              ),
            },
      );
    });
  const download = (visit: CompletedVisit, documentId: string) =>
    void busy.run(visit.dueWorkId, async () => {
      const result = await getDocumentSignedUrl(documentId).catch(() => ({ success: false as const }));
      if (result.success) window.location.assign(result.signedUrl);
      else showBanner({ variant: 'error', message: 'Der Servicebericht konnte nicht geladen werden.' });
    });
  return { create, download, deliver, isBusy: busy.isBusy };
}

type ReportActions = ReturnType<typeof useReportActions>;

export function ServiceReportList({ initial }: { initial: CompletedVisitPage }): ReactElement {
  const navigation = useListNavigation();
  return (
    <ServiceReportPage
      key={initial.page}
      initial={initial}
      paging={navigation.busy}
      onPageChange={(page) => navigation.navigate({ [SERVICE_REPORT_PAGE_PARAM]: page })}
    />
  );
}

function ServiceReportPage({
  initial,
  paging,
  onPageChange,
}: {
  initial: CompletedVisitPage;
  paging: boolean;
  onPageChange: (page: number) => void;
}): ReactElement {
  const { activeOrgId } = useOrganization();
  const [delivering, setDelivering] = useState<CompletedVisit | null>(null);
  // Reads over GET, outside the Server Action queue the report action uses.
  const live = useLiveView<CompletedVisitPage | null>({
    tables: ['maintenance_due_work', 'documents'],
    initialData: initial,
    read: async ({ signal }) => {
      if (!activeOrgId) return { ok: false as const };
      const result = await readInBackground(
        'completed-maintenance-visits',
        { organizationId: activeOrgId, page: initial.page },
        signal,
      );
      // A read refused for lack of access takes the visits with it; a failed one keeps them stale.
      if (!result.success && isMaintenanceAccessRefusal(result.error))
        return { ok: true as const, data: null, onCommit: () => setDelivering(null) };
      return result.success
        ? { ok: true as const, data: result.page }
        : { ok: false as const, error: result.error };
    },
  });
  const actions = useReportActions(live.refresh, setDelivering);
  const view = live.data === undefined ? initial : live.data;
  if (view === null)
    return (
      <SectionError
        title="Die abgeschlossenen Wartungsbesuche konnten nicht geladen werden"
        onRetry={live.replace}
      />
    );

  return (
    <StaleRegion stale={live.isStale} onRetry={live.replace}>
      {view.total === 0 ? (
        <EmptyState
          title="Noch keine abgeschlossenen Wartungsbesuche"
          reason="Ein Servicebericht entsteht aus einem abgeschlossenen Wartungsbesuch."
          nextStep="Schließe eine Fälligkeit mit ihrem Nachweis ab. Danach erstellst du hier den Bericht."
        />
      ) : (
        <>
          <MaintenanceRows
            columns={VISIT_COLUMNS}
            stacked={view.items.map((visit) => (
              <StackedVisit key={visit.dueWorkId} visit={visit} actions={actions} />
            ))}
          >
            {view.items.map((visit) => (
              <VisitRow key={visit.dueWorkId} visit={visit} actions={actions} />
            ))}
          </MaintenanceRows>
          <ListPagination
            page={view.page}
            total={view.total}
            pageSize={view.pageSize}
            onPageChange={onPageChange}
            busy={paging}
            label="Abgeschlossene Wartungsbesuche"
          />
        </>
      )}
      {delivering?.latestReport && (
        <ServiceReportDeliveryDialog
          reportId={delivering.latestReport.id}
          visitLabel={`${formatGermanDate(delivering.completedOn)} · ${delivering.planNumber} · ${delivering.clientName}`}
          onClose={() => setDelivering(null)}
        />
      )}
    </StaleRegion>
  );
}

'use client';

import { useEffect, useRef } from 'react';

import { MaintenanceContractDocumentsSkeleton } from '@/components/loading-states/maintenance-contract-skeleton';
import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { useLiveView } from '@/hooks/use-live-view';
import { readInBackground } from '@/lib/data/background-read-client';
import { isDocumentLinkRefreshEvent } from '@/lib/documents/realtime';
import type { MaintenanceContractDetail } from '@/lib/maintenance/contract-page';
import { contractFiles } from './maintenance-contract-record';

/** The contract's files, read beside the record: they load, fail and refresh without it. */
export function MaintenanceContractDocuments({
  coverage,
}: {
  coverage: Pick<MaintenanceContractDetail['coverage'], 'id' | 'coverageNumber'>;
}) {
  const view = useLiveView({
    // Each file also names what else it is linked to.
    tables: [
      'documents',
      'document_links',
      'document_audit_events',
      'document_versions',
      'invoices',
      'client_requests',
      'clients',
      'employee_records',
      'installed_equipment',
      'job_assignments',
      'jobs',
      'maintenance_coverages',
      'offers',
      'organization_members',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
      'profile_signals',
      'projects',
      'service_cases',
    ],
    eventFilter: isDocumentLinkRefreshEvent,
    resetKey: coverage.id,
    read: async ({ signal }) => {
      const result = await readInBackground(
        'maintenance-coverage-documents',
        { maintenanceCoverageId: coverage.id },
        signal,
      );
      return result.success ? { ok: true, data: result.documents } : { ok: false };
    },
  });
  // A save on a file renders the route again, and with it a new contract: the files follow with their own read,
  // so the change shows without waiting for its live event.
  const { refresh } = view;
  const renderedFor = useRef(coverage);
  useEffect(() => {
    if (renderedFor.current === coverage) return;
    renderedFor.current = coverage;
    void refresh();
  }, [coverage, refresh]);
  if (view.isLoading) return <MaintenanceContractDocumentsSkeleton />;
  if (!view.data)
    return (
      <Section
        title={contractFiles.title}
        state={{
          kind: 'failed',
          message: 'Die Dokumente dieses Wartungsvertrags konnten nicht geladen werden',
          retry: view.replace,
        }}
      />
    );
  return (
    <StaleRegion
      stale={view.isStale}
      onRetry={view.replace}
      notice="Die Dokumente konnten nicht aktualisiert werden und sind eventuell nicht mehr aktuell."
    >
      <ContextualDocumentsSection
        {...contractFiles}
        showCount
        documents={view.data}
        documentTarget={{ kind: 'maintenance_coverage', maintenanceCoverageId: coverage.id }}
        contextLabel={coverage.coverageNumber}
        retryStale={view.isStale ? view.replace : undefined}
        canUpload
        canManage
        keepUploadedDocumentsVisible
      />
    </StaleRegion>
  );
}

'use client';

import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import type { MaintenanceContractFiles } from '@/lib/maintenance/contract-page';
import { contractFiles } from './maintenance-contract-record';

/** The contract's files arrive with the route in a read of their own: they load, fail and recover alone. */
export function MaintenanceContractDocuments({
  coverageNumber,
  files,
}: {
  coverageNumber: string;
  /** Null when this render could not read the files. */
  files: MaintenanceContractFiles | null;
}) {
  const { shown, stale } = useGroupRead(files);
  if (!shown)
    return (
      <Section
        title={contractFiles.title}
        state={{
          kind: 'failed',
          message: 'Die Dokumente dieses Wartungsvertrags konnten nicht geladen werden',
        }}
      />
    );
  const retryStale = async () => {
    await stale.onRetry();
  };
  // The files bring their own heading and actions: the section around them has no title.
  return (
    <Section
      state={{
        kind: 'ready',
        content: (
          <StaleRegion
            stale={stale.stale}
            onRetry={stale.onRetry}
            notice="Die Dokumente konnten nicht aktualisiert werden und sind eventuell nicht mehr aktuell."
          >
            <ContextualDocumentsSection
              {...contractFiles}
              showCount
              documents={shown.documents}
              documentTarget={{ kind: 'maintenance_coverage', maintenanceCoverageId: shown.coverageId }}
              contextLabel={coverageNumber}
              retryStale={stale.stale ? retryStale : undefined}
              canUpload
              canManage
              keepUploadedDocumentsVisible
            />
          </StaleRegion>
        ),
      }}
    />
  );
}

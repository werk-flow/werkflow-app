'use client';

import { NextVisitsContext } from '@/components/auftraege/list/job-date';
import type { OrgMemberOption } from '@/components/auftraege/shared/employee-multi-select';
import { EmbeddedAuftraegeSection } from '@/components/shared/embedded-auftraege-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import { Section } from '@/components/shared/section';
import { resolveVisibleAuftraegeColumns, type AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { ClientJobs } from '@/lib/jobs/related-job-reads';
import type { Client } from '@/lib/jobs/types';

/** The jobs and projects linked to the customer. */
export function ClientLinkedWorkSection({
  client,
  linkedWork: read,
  members: team,
  visibleColumns,
}: {
  client: Client;
  /** Null for a failed read. A failed visit read leaves the rows their planned dates. */
  linkedWork: ClientJobs | null;
  /** The company's people, whom the rows and the create dialog name; null for a failed read. */
  members: OrgMemberOption[] | null;
  visibleColumns: AuftraegeColumnId[];
}) {
  const { shown: linkedWork, stale } = useGroupRead(read, client.id);
  const { shown: members } = useGroupRead(team, client.id);
  const title = 'Aufträge & Projekte';
  if (!linkedWork || !members)
    return (
      <Section
        title={title}
        state={{
          kind: 'failed',
          message: 'Die Aufträge und Projekte dieses Kunden konnten nicht geladen werden',
        }}
      />
    );
  return (
    <StaleRegion stale={stale.stale || !team} onRetry={stale.onRetry}>
      <NextVisitsContext value={linkedWork.nextVisits ?? {}}>
        <EmbeddedAuftraegeSection
          title={title}
          notice={
            linkedWork.nextVisits === null && (
              <RegionLoadError title="Die nächsten Einsätze konnten nicht geladen werden" className="mb-4">
                Die Liste zeigt stattdessen das geplante Datum.
              </RegionLoadError>
            )
          }
          jobs={linkedWork.jobs}
          projects={linkedWork.projects}
          clientMap={linkedWork.clientMap}
          jobAssignmentMap={linkedWork.jobAssignmentMap}
          members={members}
          listOf="client"
          hideClientColumn
          defaultClient={client}
          readOnlyClient
          isAdminOrManager
          visibleColumns={resolveVisibleAuftraegeColumns(visibleColumns, { hideClientColumn: true })}
          emptyTitle="Keine Aufträge"
          emptyReason="Diesem Kunden sind derzeit keine Aufträge oder Projekte zugeordnet."
        />
      </NextVisitsContext>
    </StaleRegion>
  );
}

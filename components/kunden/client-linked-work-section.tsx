'use client';

import { NextVisitsContext } from '@/components/auftraege/list/job-date';
import type { OrgMemberOption } from '@/components/auftraege/shared/employee-multi-select';
import { EmbeddedAuftraegeSection } from '@/components/shared/embedded-auftraege-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { Section } from '@/components/shared/section';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { ClientJobs } from '@/lib/jobs/related-job-reads';
import type { Client } from '@/lib/jobs/types';
import { buildUnifiedList, splitEntries } from '@/lib/jobs/unified-list';

/** The jobs and projects linked to the customer. */
export function ClientLinkedWorkSection({
  client,
  linkedWork,
  members,
  visibleColumns,
}: {
  client: Client;
  /** Null for a failed read. A failed visit read leaves the rows their planned dates. */
  linkedWork: ClientJobs | null;
  /** The company's people, whom the rows and the create dialog name; null for a failed read. */
  members: OrgMemberOption[] | null;
  visibleColumns: AuftraegeColumnId[];
}) {
  const title = 'Zugeordnete Aufträge & Projekte';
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
  const { active } = splitEntries(buildUnifiedList(linkedWork.jobs, linkedWork.projects));
  return (
    <Section
      title={title}
      {...(active.length > 0 && { count: active.length })}
      state={{
        kind: 'ready',
        content: (
          <NextVisitsContext value={linkedWork.nextVisits ?? {}}>
            {linkedWork.nextVisits === null && (
              <RegionLoadError title="Die nächsten Einsätze konnten nicht geladen werden" className="mb-4">
                Die Liste zeigt stattdessen das geplante Datum.
              </RegionLoadError>
            )}
            <EmbeddedAuftraegeSection
              jobs={linkedWork.jobs}
              projects={linkedWork.projects}
              clientMap={linkedWork.clientMap}
              jobAssignmentMap={linkedWork.jobAssignmentMap}
              members={members}
              lockedClientLabel={client.name}
              hideClientColumn
              defaultClient={client}
              readOnlyClient
              isAdminOrManager
              visibleColumns={visibleColumns}
              emptyTitle="Keine Aufträge"
              emptyReason="Diesem Kunden sind derzeit keine Aufträge oder Projekte zugeordnet."
            />
          </NextVisitsContext>
        ),
      }}
    />
  );
}

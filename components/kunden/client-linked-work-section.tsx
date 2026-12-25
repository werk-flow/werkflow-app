'use client';

import { Briefcase } from 'lucide-react';

import { NextVisitsContext } from '@/components/auftraege/list/job-date';
import type { OrgMemberOption } from '@/components/auftraege/shared/employee-multi-select';
import { EmbeddedAuftraegeSection } from '@/components/shared/embedded-auftraege-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { ClientJobs } from '@/lib/jobs/related-job-reads';
import type { Client } from '@/lib/jobs/types';

/** The jobs and projects linked to the customer. */
export function ClientLinkedWorkSection({
  client,
  linkedWork,
  members,
  isAdminOrManager,
  visibleColumns,
}: {
  client: Client;
  /** Null for a failed read. A failed visit read leaves the rows their planned dates. */
  linkedWork: ClientJobs | null;
  members: OrgMemberOption[];
  isAdminOrManager: boolean;
  visibleColumns: AuftraegeColumnId[];
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Briefcase className="size-4 text-muted-foreground" />
        <SectionTitle>Zugeordnete Aufträge & Projekte</SectionTitle>
      </div>
      {linkedWork ? (
        <NextVisitsContext value={linkedWork.nextVisits ?? {}}>
          {linkedWork.nextVisits === null && (
            <RegionLoadError title="Die nächsten Einsätze konnten nicht geladen werden">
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
            isAdminOrManager={isAdminOrManager}
            visibleColumns={visibleColumns}
            emptyTitle="Keine Aufträge"
            emptyReason="Diesem Kunden sind derzeit keine Aufträge oder Projekte zugeordnet."
          />
        </NextVisitsContext>
      ) : (
        <RegionLoadError title="Die Aufträge und Projekte dieses Kunden konnten nicht geladen werden" />
      )}
    </div>
  );
}

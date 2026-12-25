'use client';

import { EmbeddedAuftraegeSection } from '@/components/shared/embedded-auftraege-section';
import type { MemberDetail } from '@/lib/members/actions';
import type { NextVisits } from '@/lib/jobs/shown-date';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { OrgMemberOption } from '@/components/auftraege/shared/employee-multi-select';
import { Section } from '@/components/shared/section';

type MitarbeiterDetailAssignedJobsProps = {
  member: MemberDetail;
  /** `null` when the jobs failed to load. */
  jobs: Job[] | null;
  projects: ProjectWithDetails[];
  clientMap: Record<string, string>;
  jobAssignmentMap: Record<string, string[]>;
  nextVisits: NextVisits | null;
  members: OrgMemberOption[];
  isAdminOrManager: boolean;
  visibleColumns: AuftraegeColumnId[];
};

/** Right column of the member detail page: the jobs assigned to the member. */
export function MitarbeiterDetailAssignedJobs({
  member,
  jobs,
  projects,
  clientMap,
  jobAssignmentMap,
  nextVisits,
  members,
  isAdminOrManager,
  visibleColumns,
}: MitarbeiterDetailAssignedJobsProps) {
  const title = 'Zugewiesene Aufträge';
  if (!jobs)
    return (
      <Section title={title} state={{ kind: 'failed', message: 'Aufträge konnten nicht geladen werden' }} />
    );
  return (
    <EmbeddedAuftraegeSection
      title={title}
      jobs={jobs}
      projects={projects}
      clientMap={clientMap}
      jobAssignmentMap={jobAssignmentMap}
      nextVisits={nextVisits}
      members={members}
      listOf="employee"
      defaultEmployeeIds={[member.userId]}
      isAdminOrManager={isAdminOrManager}
      hideProjectCreation
      hideEmptyProjects
      visibleColumns={visibleColumns}
      emptyTitle="Keine Aufträge zugewiesen"
      emptyReason="Diesem Mitarbeiter sind derzeit keine Aufträge zugewiesen."
    />
  );
}

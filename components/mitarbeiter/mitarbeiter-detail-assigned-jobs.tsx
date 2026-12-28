'use client';

import { EmbeddedAuftraegeSection } from '@/components/shared/embedded-auftraege-section';
import type { MemberDetail } from '@/lib/members/actions';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { OrgMemberOption } from '@/components/auftraege/shared/employee-multi-select';
import { ASSIGNED_JOBS as title } from './mitarbeiter-detail-labels';
import { Section } from '@/components/shared/section';

type MitarbeiterDetailAssignedJobsProps = {
  member: MemberDetail;
  /** `null` when the jobs failed to load. */
  jobs: Job[] | null;
  projects: ProjectWithDetails[];
  clientMap: Record<string, string>;
  jobAssignmentMap: Record<string, string[]>;
  members: OrgMemberOption[];
  isAdminOrManager: boolean;
  visibleColumns: AuftraegeColumnId[];
};

/** Work assigned to this member, below the current week. */
export function MitarbeiterDetailAssignedJobs({
  member,
  jobs,
  projects,
  clientMap,
  jobAssignmentMap,
  members,
  isAdminOrManager,
  visibleColumns,
}: MitarbeiterDetailAssignedJobsProps) {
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

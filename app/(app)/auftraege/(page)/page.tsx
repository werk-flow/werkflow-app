import { readWorkList } from '@/lib/jobs/work-list-read';
import {
  defaultJobListDirection,
  jobListHref,
  parseJobListQuery,
  type ListSearchParams,
} from '@/lib/jobs/list-page';
import { WorkListResults } from '@/components/auftraege/work-list-results';
import { Suspense } from 'react';

import { resolvePageMembership } from '@/lib/org/page-context';
import { getOrganizationUserPreferencesForView } from '@/lib/data/cached';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { AuftraegeContent } from '@/components/auftraege/list/auftraege-content';
import { AuftraegeContentSkeleton } from '@/components/loading-states/auftraege-content-skeleton';
import { getOrgMembersForUser } from '@/lib/members/queries';
import {
  DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS,
  type AuftraegeColumnId,
} from '@/lib/jobs/auftraege-table-columns';

async function AuftraegeData({
  activeOrgId,
  userId,
  isAdminOrManager,
  initialVisibleColumns,
  searchParams,
}: {
  activeOrgId: string;
  userId: string;
  isAdminOrManager: boolean;
  initialVisibleColumns: AuftraegeColumnId[];
  searchParams: Promise<ListSearchParams>;
}) {
  const params = await searchParams;
  const direction = defaultJobListDirection(isAdminOrManager);
  const queries = {
    active: parseJobListQuery(params, 'active', initialVisibleColumns, direction),
    parked: parseJobListQuery(params, 'parked', initialVisibleColumns, direction),
    archived: parseJobListQuery(params, 'archived', initialVisibleColumns, direction),
  };
  const [list, people] = await Promise.allSettled([
    readWorkList(queries, activeOrgId, userId),
    getOrgMembersForUser(activeOrgId, userId),
  ]);
  const page = list.status === 'fulfilled' ? list.value : null;
  const team = people.status === 'fulfilled' ? people.value : null;
  const key = `${activeOrgId}:${userId}:${isAdminOrManager}`;
  const members = team?.success
    ? team.members.map((member) => ({
        userId: member.user_id,
        firstName: member.first_name,
        lastName: member.last_name,
        role: member.role,
      }))
    : null;
  // Only the office's read counts the work without a date, so the page never shows a list read for another role.
  const readForOffice = page?.pagination.pages.active.statusCounts.undated !== undefined;
  if (!page || !members || isAdminOrManager !== readForOffice)
    return (
      <WorkListResults
        key={key}
        queries={queries}
        failure={{ members: members ?? [], officeColumns: isAdminOrManager ? initialVisibleColumns : null }}
      >
        {null}
      </WorkListResults>
    );
  return (
    <WorkListResults key={key} queries={queries}>
      <AuftraegeContent
        jobs={page.jobs}
        projects={page.projects}
        jobAssignmentMap={page.jobAssignmentMap}
        clientMap={page.clientMap}
        pagination={page.pagination}
        interruptedHref={jobListHref({ active: { status: 'interrupted' } })}
        office={
          isAdminOrManager
            ? { organizationId: activeOrgId, planHref: jobListHref({ active: { undated: true } }) }
            : undefined
        }
        isAdminOrManager={isAdminOrManager}
        visibleColumns={initialVisibleColumns}
        members={members}
      />
    </WorkListResults>
  );
}

export default async function AuftraegePage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: Promise<ListSearchParams>;
}) {
  const { user, membership } = await resolvePageMembership();

  if (!membership) return <p className="text-muted-foreground">Bitte wähle zuerst eine Organisation aus.</p>;
  const { visibleColumns } = await getOrganizationUserPreferencesForView(membership.orgId, user.id);
  const data = (
    <AuftraegeData
      activeOrgId={membership.orgId}
      userId={user.id}
      isAdminOrManager={canDoOfficeWork(membership.role)}
      initialVisibleColumns={visibleColumns}
      searchParams={searchParams}
    />
  );
  // loading.tsx already shows every column. Only replace it when the person hid columns.
  if (visibleColumns.length === DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS.length) return data;
  return <Suspense fallback={<AuftraegeContentSkeleton visibleColumns={visibleColumns} />}>{data}</Suspense>;
}

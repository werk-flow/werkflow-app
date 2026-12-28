import { readWorkList } from '@/lib/jobs/work-list-read';
import {
  defaultJobListDirection,
  jobListHref,
  parseJobListQuery,
  type ListSearchParams,
} from '@/lib/jobs/list-page';
import { Suspense } from 'react';

import { resolvePageMembership } from '@/lib/org/page-context';
import { getOrganizationUserPreferencesForView } from '@/lib/data/cached';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { WorkListResults } from '@/components/auftraege/work-list-results';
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
  const result = await Promise.all([
    readWorkList(queries, activeOrgId),
    getOrgMembersForUser(activeOrgId, userId),
  ]).catch(() => null);
  const read =
    result && result[0] && result[1].success
      ? {
          ...result[0].page,
          undated: result[0].undated,
          planHref: jobListHref({ active: { undated: true } }),
          interruptedHref: jobListHref({ active: { status: 'interrupted' } }),
          isAdminOrManager,
          visibleColumns: initialVisibleColumns,
          members: result[1].members.map((member) => ({
            userId: member.user_id,
            firstName: member.first_name,
            lastName: member.last_name,
            role: member.role,
          })),
        }
      : null;
  return <WorkListResults key={`${activeOrgId}:${userId}:${isAdminOrManager}`} read={read} />;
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

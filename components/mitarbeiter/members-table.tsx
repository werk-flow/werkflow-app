'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { ListResultRow } from '@/components/shared/list-rows';
import { PageActionButton } from '@/components/shared/page-action';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import { TableActionsCell } from '@/components/ui/row-actions';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import type { OrgMemberInfo } from '@/lib/members/actions';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { PersonnelListEntry } from '@/lib/personnel/record-read-actions';
import type { DailyTarget } from '@/lib/personnel/targets';
import { getEmploymentState } from '@/lib/personnel/types';
import { ROLE_LABELS, type OrgRole } from '@/lib/roles';
import type { MemberStatus } from '@/lib/time-tracking/member-day';
import { PreviewTrigger, type PersonPreview } from './personnel-preview';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { formatBerlin } from '@/lib/utils';
import { HoursDisplay } from './hours-display';
import { MemberActionsMenu } from './member-actions-menu';
import { memberStatusVisibility } from './member-status-visibility';
import { memberColumns, PROGRESS_SKELETON, STATUS_SKELETON } from './members-table-columns';
import { EmploymentStateBadge } from './personnel-state-badges';
import { StatusBadge } from './status-badge';

export type OrgMember = OrgMemberInfo;

type RoleChangeHandler = (
  memberId: string,
  newRole: OrgRole,
  firstName: string,
  lastName: string,
) => Promise<string | null>;

interface MembersTableProps {
  members: OrgMember[];
  preview?: PersonPreview;
  rows?: MemberRow[];
  currentUserId: string;
  currentUserRole: OrgRole;
  onRoleChange: RoleChangeHandler;
  /** Status data from polling hook */
  statusMap?: Record<string, MemberStatus>;
  /**
   * The first status read is still running. Only the two status cells of a
   * member without a status yet show a skeleton; the rows stay on screen.
   */
  isStatusLoading?: boolean;
  /**
   * The status read failed. A member without a last-known status shows
   * „Status nicht geladen“ instead of a status the read never delivered.
   */
  isStatusUnavailable?: boolean;
  /** Rows with a change in flight (role change until refreshed props land). */
  busyMemberIds?: ReadonlySet<string>;
  /** Resolved daily targets per member (P1-04) */
  targetsByUserId?: Record<string, DailyTarget> | undefined;
  personnelByUserId?: Record<string, PersonnelListEntry> | undefined;
  removalBlockedByUserId?: Record<string, string> | undefined;
}

/** What one member's row shows; the table and the phone list place the same parts. */
export function memberRow(
  member: OrgMember,
  {
    currentUserId,
    currentUserRole,
    onRoleChange,
    statusMap,
    isStatusLoading,
    isStatusUnavailable = false,
    busyMemberIds,
    targetsByUserId,
    personnelByUserId,
    removalBlockedByUserId,
  }: MembersTableProps,
) {
  const id = member.user_id;
  const name = `${member.first_name} ${member.last_name}`.trim() || member.email;
  const status = statusMap?.[id];
  const visibility = memberStatusVisibility(
    { userId: currentUserId, role: currentUserRole },
    { userId: id, role: member.role, hasStatus: Boolean(status) },
    isStatusUnavailable,
  );
  const awaitsStatus = isStatusLoading && !status;
  const personnel = personnelByUserId?.[id];
  const employment = personnel && getEmploymentState(personnel.record);
  const isBusy = busyMemberIds?.has(id) ?? false;

  return {
    id,
    name,
    email: member.email,
    role: ROLE_LABELS[member.role],
    joinedAt: member.joined_at,
    href: `/mitarbeiter/${id}`,
    isBusy,
    status: visibility === 'visible' && !awaitsStatus ? (status?.status ?? 'clocked_out') : undefined,
    presence: awaitsStatus ? (
      STATUS_SKELETON
    ) : (
      <StatusBadge
        status={status?.status}
        isClockedIn={status?.isClockedIn ?? false}
        isPending={status?.isPending ?? false}
        visibility={visibility}
      />
    ),
    // Everybody here is a member, so only another employment state says something new.
    employment: employment && employment !== 'aktiv' && <EmploymentStateBadge state={employment} />,
    day: awaitsStatus ? (
      PROGRESS_SKELETON
    ) : (
      <HoursDisplay
        status={status}
        visibility={visibility}
        target={targetsByUserId?.[id]}
        exitShown={employment === 'ausgeschieden'}
      />
    ),
    menu: (
      <MemberActionsMenu
        memberId={id}
        memberName={name}
        memberFirstName={member.first_name}
        memberLastName={member.last_name}
        memberRole={member.role}
        currentUserId={currentUserId}
        currentUserRole={currentUserRole}
        removalBlockedMessage={removalBlockedByUserId?.[id]}
        isBusy={isBusy}
        onRoleChange={onRoleChange}
      />
    ),
  };
}

type MemberRow = ReturnType<typeof memberRow>;

function MemberPhoneRow({ row, showActions }: { row: MemberRow; showActions: boolean }) {
  return (
    <div role="group" aria-label={row.name} {...unconfirmedMarker(row.isBusy)}>
      <ListResultRow
        title={row.name}
        link={{ href: row.href, title: `${row.name}, ${row.email}` }}
        status={row.presence}
        subtitle={`${row.role} · ${row.email}`}
        meta={
          <>
            {row.employment}
            <span className="mr-1 tabular-nums">
              Beigetreten: {formatBerlin(row.joinedAt, 'shortYearDate')}
            </span>
            {row.day}
          </>
        }
        actions={showActions && row.menu}
      />
    </div>
  );
}

function MemberTableRow({
  row,
  showActions,
  preview,
}: {
  row: MemberRow;
  showActions: boolean;
  preview: PersonPreview | undefined;
}) {
  const router = useRouter();
  const { href } = row;
  return (
    <TableRow
      interactive
      open={preview?.id === row.id}
      onClick={() => (preview ? preview.choose(row.id) : router.push(href))}
      {...rowIntentPrefetch(() => router.prefetch(href))}
    >
      <TableCell identity className="max-w-0">
        <div className="flex items-center gap-2">
          <Link
            href={href}
            title={row.name}
            onClick={(event) => event.stopPropagation()}
            className="truncate rounded-sm font-semibold hover:underline focus-control"
          >
            {row.name}
          </Link>
          <InlinePending active={row.isBusy} />
        </div>
        <div title={row.email} className="truncate text-xs text-muted-foreground">
          <PreviewTrigger row={row} preview={preview}>
            {row.email}
          </PreviewTrigger>
        </div>
      </TableCell>
      <TableCell>
        <Badge variant="accent">{row.role}</Badge>
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap items-center gap-2">
          {row.presence}
          {row.employment}
        </div>
      </TableCell>
      <TableCell>{row.day}</TableCell>
      <TableCell className="tabular-nums">{formatBerlin(row.joinedAt, 'date')}</TableCell>
      {showActions && <TableActionsCell className="text-right">{row.menu}</TableActionsCell>}
    </TableRow>
  );
}

// No loading prop on purpose: the list never turns into a skeleton over data
// it already has (feedback canon); `MembersTableSkeleton` serves loading.tsx.
export function MembersTable(props: MembersTableProps) {
  const { members, currentUserRole } = props;
  if (members.length === 0) {
    return (
      <EmptyState
        title="Noch keine Mitarbeiter"
        reason="Außer dir ist noch niemand in der Organisation."
        action={<PageActionButton variant="outline">Team einladen</PageActionButton>}
      />
    );
  }

  const showActions = canDoOfficeWork(currentUserRole);
  const rows = props.rows ?? members.map((member) => memberRow(member, props));
  return (
    <>
      <div className="divide-y md:hidden">
        {rows.map((row) => (
          <MemberPhoneRow key={row.id} row={row} showActions={showActions} />
        ))}
      </div>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={memberColumns(showActions)} />
          <TableBody>
            {rows.map((row) => (
              <MemberTableRow preview={props.preview} key={row.id} row={row} showActions={showActions} />
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

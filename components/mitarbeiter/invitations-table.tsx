'use client';

import { MoreHorizontal } from 'lucide-react';
import type { ReactNode } from 'react';
import { PageActionButton } from '@/components/shared/page-action';
import { Badge, StatusPill } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';

import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListRow } from '@/components/ui/list-row';
import { PendingRow } from '@/components/ui/pending-row';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, hiddenHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { useBusyIds } from '@/hooks/use-busy-id';
import type { OptimisticListItem } from '@/hooks/use-optimistic-list';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { InviteActionsMenu } from './invite-actions-menu';
import type { OrgRole } from '@/lib/roles';
import { ROLE_LABELS } from '@/lib/roles';
import { cn, formatBerlin } from '@/lib/utils';

export type Invite = {
  id: string;
  email: string;
  status: 'pending' | 'accepted' | 'expired' | 'cancelled';
  invited_role: OrgRole;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
};

const PENDING_LABEL = 'Einladung wird gesendet';

const STATUS_LABELS = {
  pending: 'Ausstehend',
  accepted: 'Akzeptiert',
  expired: 'Abgelaufen',
  cancelled: 'Storniert',
} as const;

// One column definition for the loaded table and its skeleton (design canon).
// Invitation rows do nothing on click, so neither rows nor skeletons hover.
const INVITATION_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'email', header: 'E-Mail', skeleton: <Skeleton className="h-5 w-48" /> },
  {
    id: 'role',
    header: 'Rolle',
    className: 'w-[140px]',
    skeleton: <Skeleton className="h-[22px] w-20 rounded-full" />,
  },
  {
    id: 'status',
    header: 'Status',
    className: 'w-[120px]',
    skeleton: <Skeleton className="h-[22px] w-16 rounded-full" />,
  },
  {
    id: 'invitedAt',
    header: 'Eingeladen am',
    className: 'w-[150px]',
    skeleton: <Skeleton className="h-5 w-20" />,
  },
  {
    id: 'expiresAt',
    header: 'Läuft ab am',
    className: 'w-[140px]',
    skeleton: <Skeleton className="h-5 w-20" />,
  },
  {
    id: 'actions',
    header: hiddenHeader('Aktionen'),
    className: 'w-[50px]',
    skeleton: (
      <ButtonSkeleton variant="ghost" size="icon">
        <MoreHorizontal />
      </ButtonSkeleton>
    ),
  },
];

function displayStatusFor(invite: Invite) {
  const isExpired = invite.status === 'pending' && new Date(invite.expires_at) < new Date();
  return { isExpired, displayStatus: isExpired ? ('expired' as const) : invite.status };
}

// A plain function, not a component: a wrapper around `Badge` costs one more render in every row.
function roleBadge(role: OrgRole, padding: 'px-1.5' | 'px-2.5'): ReactNode {
  return (
    <Badge variant="accent" className={cn('border-0', padding)}>
      {ROLE_LABELS[role]}
    </Badge>
  );
}

/** Mobile counterpart of `PendingRow`: the draft, dimmed, without actions. */
function PendingInviteCard({ invite }: { invite: Invite }) {
  return (
    <ListRow unconfirmed role="status" aria-label={PENDING_LABEL} data-pending-row="" className="opacity-70">
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center gap-2">
          <InlinePending active label={PENDING_LABEL} />
          <p className="min-w-0 font-medium truncate text-sm">{invite.email}</p>
          <StatusPill domain="invitation" state="pending" size="xs">
            {STATUS_LABELS.pending}
          </StatusPill>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          {roleBadge(invite.invited_role, 'px-1.5')}
        </div>
      </div>
    </ListRow>
  );
}

type RowBusy = {
  isBusy: boolean;
  run: <Result>(task: () => Promise<Result>) => Promise<Result>;
};

// Mobile card component for a single invite
function InviteCard({
  invite,
  busy,
  waitForChange,
}: {
  invite: Invite;
  busy: RowBusy;
  waitForChange: () => Promise<void>;
}) {
  const { isExpired, displayStatus } = displayStatusFor(invite);

  return (
    <ListRow>
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center gap-2">
          <p className="min-w-0 font-medium truncate text-sm">{invite.email}</p>
          <StatusPill domain="invitation" state={displayStatus} size="xs">
            {STATUS_LABELS[displayStatus]}
          </StatusPill>
          <InlinePending active={busy.isBusy} />
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          {roleBadge(invite.invited_role, 'px-1.5')}
          <span className="text-muted-foreground">·</span>
          <span>Eingeladen: {formatBerlin(invite.created_at, 'shortYearDate')}</span>
          <span className="text-muted-foreground">·</span>
          <span>Läuft ab: {formatBerlin(invite.expires_at, 'shortYearDate')}</span>
        </div>
      </div>
      <InviteActionsMenu
        inviteId={invite.id}
        inviteEmail={invite.email}
        status={invite.status}
        isExpired={isExpired}
        busy={busy}
        waitForChange={waitForChange}
      />
    </ListRow>
  );
}

/** Desktop row of a draft invite until the server confirms it. */
function PendingInviteRow({ invite }: { invite: Invite }) {
  return (
    <PendingRow
      columns={INVITATION_COLUMNS}
      label={PENDING_LABEL}
      cells={{
        email: <span className="font-medium">{invite.email}</span>,
        role: roleBadge(invite.invited_role, 'px-2.5'),
        status: (
          <StatusPill domain="invitation" state="pending" size="lg">
            {STATUS_LABELS.pending}
          </StatusPill>
        ),
        actions: <span className="block size-8" />,
      }}
    />
  );
}

// Desktop table row for a single invite
function InviteTableRow({
  invite,
  busy,
  waitForChange,
}: {
  invite: Invite;
  busy: RowBusy;
  waitForChange: () => Promise<void>;
}) {
  const { isExpired, displayStatus } = displayStatusFor(invite);

  return (
    <TableRow>
      <TableCell className="font-medium">
        <span className="flex items-center gap-2">
          {invite.email}
          <InlinePending active={busy.isBusy} />
        </span>
      </TableCell>
      <TableCell>{roleBadge(invite.invited_role, 'px-2.5')}</TableCell>
      <TableCell>
        <StatusPill domain="invitation" state={displayStatus} size="lg">
          {STATUS_LABELS[displayStatus]}
        </StatusPill>
      </TableCell>
      <TableCell className="text-muted-foreground">{formatBerlin(invite.created_at, 'date')}</TableCell>
      <TableCell className="text-muted-foreground">{formatBerlin(invite.expires_at, 'date')}</TableCell>
      <TableCell>
        <InviteActionsMenu
          inviteId={invite.id}
          inviteEmail={invite.email}
          status={invite.status}
          isExpired={isExpired}
          busy={busy}
          waitForChange={waitForChange}
        />
      </TableCell>
    </TableRow>
  );
}

interface InvitationsTableProps {
  /** Server invites plus the optimistic rows of invites just sent. */
  rows: OptimisticListItem<Invite>[];
}

// No loading prop on purpose: the list never turns into a skeleton over data
// it already has (feedback canon).
export function InvitationsTable({ rows }: InvitationsTableProps) {
  // Row actions mark only their row; after the server confirms, the row stays
  // marked until the refreshed list lands. `rows` changes identity with the
  // server list (and with the optimistic overlay, which a cancel or delete
  // never touches), so it serves as the settle key.
  const { run: runBusy, isBusy } = useBusyIds();
  const waitForChange = useSettleOnChange(rows);
  const rowBusy = (inviteId: string): RowBusy => ({
    isBusy: isBusy(inviteId),
    run: (task) => runBusy(inviteId, task),
  });

  if (rows.length === 0) {
    return (
      <EmptyState
        title="Noch keine Einladungen"
        reason="Gerade wartet keine Einladung auf eine Antwort."
        action={<PageActionButton variant="outline">Jemanden einladen</PageActionButton>}
      />
    );
  }

  return (
    <>
      {/* Mobile view - Card layout */}
      <div className="space-y-2 md:hidden">
        {rows.map(({ item: invite, isOptimistic }) =>
          isOptimistic ? (
            <PendingInviteCard key={invite.id} invite={invite} />
          ) : (
            <InviteCard
              key={invite.id}
              invite={invite}
              busy={rowBusy(invite.id)}
              waitForChange={waitForChange}
            />
          ),
        )}
      </div>

      {/* Desktop view - Table layout */}
      <div className="hidden md:block">
        <Table>
          <ColumnsTableHeader columns={INVITATION_COLUMNS} />
          <TableBody>
            {rows.map(({ item: invite, isOptimistic }) =>
              isOptimistic ? (
                <PendingInviteRow key={invite.id} invite={invite} />
              ) : (
                <InviteTableRow
                  key={invite.id}
                  invite={invite}
                  busy={rowBusy(invite.id)}
                  waitForChange={waitForChange}
                />
              ),
            )}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

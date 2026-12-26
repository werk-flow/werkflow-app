'use client';

import { ListResultRow } from '@/components/shared/list-rows';
import { PageActionButton } from '@/components/shared/page-action';
import { Badge, StatusPill } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import { PendingRow } from '@/components/ui/pending-row';
import { TableActionsCell } from '@/components/ui/row-actions';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, hiddenHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { useBusyIds } from '@/hooks/use-busy-id';
import type { OptimisticListItem } from '@/hooks/use-optimistic-list';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { ROLE_LABELS, type OrgRole } from '@/lib/roles';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { formatBerlin } from '@/lib/utils';
import { InviteActionsMenu } from './invite-actions-menu';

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

export const INVITE_STATUS_LABELS = {
  pending: 'Ausstehend',
  accepted: 'Akzeptiert',
  expired: 'Abgelaufen',
  cancelled: 'Storniert',
} as const;

// Invitation rows do nothing on click, so they do not hover.
const INVITATION_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'email', header: 'E-Mail', className: 'min-w-56' },
  { id: 'role', header: 'Rolle', className: 'w-32' },
  { id: 'status', header: 'Status', className: 'w-36' },
  { id: 'invitedAt', header: 'Eingeladen am', className: 'w-32' },
  { id: 'expiresAt', header: 'Läuft ab am', className: 'w-32' },
  { id: 'actions', header: hiddenHeader('Aktionen'), action: true },
];

/** Reads the clock, so a row resolves it once for its pill and its menu. */
export function displayStatusFor(invite: Invite): Invite['status'] {
  const isExpired = invite.status === 'pending' && new Date(invite.expires_at) < new Date();
  return isExpired ? 'expired' : invite.status;
}

// Plain functions, not components: a wrapper costs one more render in every row.
const roleBadge = (invite: Invite) => <Badge variant="accent">{ROLE_LABELS[invite.invited_role]}</Badge>;
/**
 * A long address may break before its „@“ and after a hyphen, so inside a word only where one part alone is
 * wider than the line. It stays one run of text: a box around each half would hide it from the page search.
 */
const mailAddress = (email: string) => {
  const at = email.lastIndexOf('@');
  return (
    <span className="min-w-0">
      {email.slice(0, at)}
      <wbr />
      {email.slice(at)}
    </span>
  );
};
const statusPill = (state: Invite['status']) => (
  <StatusPill domain="invitation" state={state}>
    {INVITE_STATUS_LABELS[state]}
  </StatusPill>
);

type RowBusy = {
  isBusy: boolean;
  run: <Result>(task: () => Promise<Result>) => Promise<Result>;
};

type InviteRowProps = { invite: Invite; busy: RowBusy; waitForChange: () => Promise<void> };

function inviteMenu({ invite, busy, waitForChange }: InviteRowProps, status: Invite['status']) {
  return (
    <InviteActionsMenu
      inviteId={invite.id}
      inviteEmail={invite.email}
      status={status}
      busy={busy}
      waitForChange={waitForChange}
    />
  );
}

function InvitePhoneRow(props: InviteRowProps) {
  const { invite, busy } = props;
  const status = displayStatusFor(invite);
  return (
    <div role="group" aria-label={invite.email} {...unconfirmedMarker(busy.isBusy)}>
      <ListResultRow
        title={mailAddress(invite.email)}
        status={statusPill(status)}
        subtitle={ROLE_LABELS[invite.invited_role]}
        meta={`Eingeladen: ${formatBerlin(invite.created_at, 'shortYearDate')} · Läuft ab: ${formatBerlin(invite.expires_at, 'shortYearDate')}`}
        actions={inviteMenu(props, status)}
      />
    </div>
  );
}

function InviteTableRow(props: InviteRowProps) {
  const { invite, busy } = props;
  const status = displayStatusFor(invite);
  return (
    <TableRow>
      <TableCell identity className="font-semibold wrap-anywhere">
        <span className="flex items-center gap-2">
          {mailAddress(invite.email)}
          <InlinePending active={busy.isBusy} />
        </span>
      </TableCell>
      <TableCell>{roleBadge(invite)}</TableCell>
      <TableCell>{statusPill(status)}</TableCell>
      <TableCell className="tabular-nums">{formatBerlin(invite.created_at, 'date')}</TableCell>
      <TableCell className="tabular-nums">{formatBerlin(invite.expires_at, 'date')}</TableCell>
      <TableActionsCell className="text-right">{inviteMenu(props, status)}</TableActionsCell>
    </TableRow>
  );
}

/** An invitation just sent, dimmed and without actions until the server confirms it. */
function PendingInvitePhoneRow({ invite }: { invite: Invite }) {
  return (
    <div data-pending-row="" {...unconfirmedMarker(true)} className="opacity-70">
      <ListResultRow
        title={mailAddress(invite.email)}
        status={statusPill('pending')}
        subtitle={ROLE_LABELS[invite.invited_role]}
        meta={<Skeleton className="h-4 w-40" />}
        actions={<InlinePending active label={PENDING_LABEL} />}
      />
    </div>
  );
}

function PendingInviteTableRow({ invite }: { invite: Invite }) {
  return (
    <PendingRow
      columns={INVITATION_COLUMNS}
      label={PENDING_LABEL}
      cells={{
        email: <span className="font-semibold wrap-anywhere">{mailAddress(invite.email)}</span>,
        role: roleBadge(invite),
        status: statusPill('pending'),
        actions: '',
      }}
    />
  );
}

interface InvitationsTableProps {
  /** Server invites plus the optimistic rows of invites just sent. */
  rows: OptimisticListItem<Invite>[];
  filter?: (invite: Invite) => boolean;
  miss?: React.ReactNode;
}

// No loading prop on purpose: the list never turns into a skeleton over data
// it already has (feedback canon).
export function InvitationsTable({ rows: all, filter, miss }: InvitationsTableProps) {
  // Row actions mark only their row; after the server confirms, the row stays
  // marked until the refreshed list lands. `rows` changes identity with the
  // server list (and with the optimistic overlay, which a cancel or delete
  // never touches), so it serves as the settle key.
  const { run: runBusy, isBusy } = useBusyIds();
  const waitForChange = useSettleOnChange(all);
  const rows = filter ? all.filter(({ item, isOptimistic }) => isOptimistic || filter(item)) : all;
  if (!rows.length && miss) return miss;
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
      <div className="divide-y md:hidden">
        {rows.map(({ item: invite, isOptimistic }) =>
          isOptimistic ? (
            <PendingInvitePhoneRow key={invite.id} invite={invite} />
          ) : (
            <InvitePhoneRow
              key={invite.id}
              invite={invite}
              busy={rowBusy(invite.id)}
              waitForChange={waitForChange}
            />
          ),
        )}
      </div>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={INVITATION_COLUMNS} />
          <TableBody>
            {rows.map(({ item: invite, isOptimistic }) =>
              isOptimistic ? (
                <PendingInviteTableRow key={invite.id} invite={invite} />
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

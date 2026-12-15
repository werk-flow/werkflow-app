'use client';

import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { ListRowActions, TableActionsCell } from '@/components/ui/row-actions';
import { cn } from '@/lib/utils';

import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { EmptyState } from '@/components/ui/empty-state';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Fragment } from 'react';
import { Building2 } from 'lucide-react';

import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListRow } from '@/components/ui/list-row';
import { PendingRow } from '@/components/ui/pending-row';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import type { OptimisticListItem } from '@/hooks/use-optimistic-list';
import { ClientActionsMenu, type ClientRowActions } from './client-actions-menu';
import { CLIENT_COLUMNS } from './clients-table-frame';
import { CustomerMatchedSites } from './customer-matched-sites';
import type { CustomerListItem } from '@/lib/clients/list-page';
import { CLIENT_TYPE_LABELS, type Client } from '@/lib/jobs/types';

interface ClientsTableProps {
  /** A search is active, so an empty list means "no match", not "nothing yet". */
  isFiltered: boolean;
  onResetSearch: () => void;
  rows: OptimisticListItem<CustomerListItem>[];
  isBusy: (clientId: string) => boolean;
  actions: ClientRowActions;
}

const PENDING_LABEL = 'Kunde wird gespeichert';

function ClientTypeBadge({ clientType, compact }: { clientType: Client['clientType']; compact?: boolean }) {
  return (
    <span
      className={
        compact
          ? 'inline-flex shrink-0 items-center rounded-full bg-neutral-soft px-1.5 py-0.5 text-xs font-medium text-neutral-soft-foreground'
          : 'inline-flex items-center rounded-full bg-neutral-soft px-2.5 py-0.5 text-xs font-medium text-neutral-soft-foreground'
      }
    >
      {CLIENT_TYPE_LABELS[clientType]}
    </span>
  );
}

function ClientContactLine({ client }: { client: Client }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
      {client.email && <span className="truncate">{client.email}</span>}
      {client.email && client.phone && <span className="text-muted-foreground">&middot;</span>}
      {client.phone && <span>{client.phone}</span>}
      {!client.email && !client.phone && <span>&mdash;</span>}
    </div>
  );
}

/** Mobile counterpart of `PendingRow`: the draft, dimmed, without actions. */
function PendingClientCard({ client }: { client: Client }) {
  return (
    <ListRow
      interactive
      unconfirmed
      role="status"
      aria-label={PENDING_LABEL}
      data-pending-row=""
      className="opacity-70"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2">
          <InlinePending active label={PENDING_LABEL} />
          <p className="min-w-0 truncate text-sm font-medium">{client.name}</p>
          <ClientTypeBadge clientType={client.clientType} compact />
        </div>
        <ClientContactLine client={client} />
      </div>
    </ListRow>
  );
}

function ClientCard({
  client,
  isBusy,
  actions,
}: {
  client: CustomerListItem;
  isBusy: boolean;
  actions: ClientRowActions;
}) {
  const router = useRouter();

  return (
    <ListRow interactive onClick={() => router.push(`/kunden/${client.id}`)}>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2">
          <Link
            href={`/kunden/${client.id}`}
            className={cn(
              'min-w-0 truncate rounded-sm text-sm font-medium hover:underline focus-control',
              PRESS_FEEDBACK_CLASS,
            )}
            onClick={(event) => event.stopPropagation()}
          >
            {client.name}
          </Link>
          <ClientTypeBadge clientType={client.clientType} compact />
          <InlinePending active={isBusy} />
        </div>
        <ClientContactLine client={client} />
        {client.matchedSites && client.matchedSites.length > 0 && (
          <div className="pt-1">
            <CustomerMatchedSites client={client} />
          </div>
        )}
      </div>
      <ListRowActions>
        <ClientActionsMenu client={client} isBusy={isBusy} actions={actions} />
      </ListRowActions>
    </ListRow>
  );
}

/** One committed customer on the desktop table; it navigates to the detail page. */
function ClientTableRow({
  client,
  isBusy,
  actions,
}: {
  client: Client;
  isBusy: boolean;
  actions: ClientRowActions;
}) {
  const router = useRouter();

  return (
    <TableRow
      interactive
      onClick={() => router.push(`/kunden/${client.id}`)}
      {...rowIntentPrefetch(() => router.prefetch(`/kunden/${client.id}`))}
    >
      <TableCell className="font-medium">
        <span className="flex items-center gap-2">
          <Link
            href={`/kunden/${client.id}`}
            className="rounded-sm hover:underline focus-control"
            onClick={(event) => event.stopPropagation()}
          >
            {client.name}
          </Link>
          <InlinePending active={isBusy} />
        </span>
      </TableCell>
      <TableCell className="px-4">
        <ClientTypeBadge clientType={client.clientType} />
      </TableCell>
      <TableCell>{client.email || '—'}</TableCell>
      <TableCell>{client.phone || '—'}</TableCell>
      <TableActionsCell>
        <ClientActionsMenu client={client} isBusy={isBusy} actions={actions} />
      </TableActionsCell>
    </TableRow>
  );
}

// No loading prop on purpose: the list never turns into a skeleton over data
// it already has (feedback canon); `ClientsTableSkeleton` (clients-table-frame.tsx) serves loading.tsx.
// A record the user just created rides along as an optimistic row.
export function ClientsTable({ rows, isBusy, actions, isFiltered, onResetSearch }: ClientsTableProps) {
  if (rows.length === 0) {
    if (actions.isArchivedView && !isFiltered)
      return (
        <EmptyState
          icon={Building2}
          title="Noch keine archivierten Kunden"
          reason="Du hast noch keinen Kunden archiviert."
          nextStep="Archivieren geht über das Aktionsmenü eines Kunden; Aufträge und Verlauf bleiben dabei erhalten."
        />
      );
    return isFiltered ? (
      <EmptyState
        icon={Building2}
        title="Keine Kunden gefunden"
        reason="Zu deiner Suche passt kein Kunde."
        resetLabel="Suche leeren"
        onReset={onResetSearch}
      />
    ) : (
      <EmptyState
        icon={Building2}
        title="Noch keine Kunden"
        reason="Deine Organisation hat noch keinen Kunden."
        nextStep="Lege oben deinen ersten Kunden an."
      />
    );
  }

  return (
    <>
      {/* Mobile view - Card layout */}
      <div className="space-y-2 md:hidden">
        {rows.map(({ item: client, isOptimistic }) =>
          isOptimistic ? (
            <PendingClientCard key={client.id} client={client} />
          ) : (
            <ClientCard key={client.id} client={client} isBusy={isBusy(client.id)} actions={actions} />
          ),
        )}
      </div>

      {/* Desktop view - Table layout */}
      <div className="hidden md:block">
        <Table>
          <ColumnsTableHeader columns={CLIENT_COLUMNS} />
          <TableBody>
            {rows.map(({ item: client, isOptimistic }) =>
              isOptimistic ? (
                <PendingRow
                  key={client.id}
                  columns={CLIENT_COLUMNS}
                  interactive
                  label={PENDING_LABEL}
                  cells={{
                    name: <span className="font-medium">{client.name}</span>,
                    type: <ClientTypeBadge clientType={client.clientType} />,
                    email: client.email || '—',
                    phone: client.phone || '—',
                    actions: <span className="block size-8" />,
                  }}
                />
              ) : (
                <Fragment key={client.id}>
                  <ClientTableRow client={client} isBusy={isBusy(client.id)} actions={actions} />
                  {client.matchedSites && client.matchedSites.length > 0 && (
                    <TableRow>
                      <TableCell colSpan={CLIENT_COLUMNS.length} className="pt-0 pl-8">
                        <CustomerMatchedSites client={client} />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ),
            )}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

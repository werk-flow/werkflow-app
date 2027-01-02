'use client';

import { memo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ListPageRows } from '@/components/shared/list-page';
import { PreviewOpener, type RowPreview } from '@/components/shared/list-preview';
import { ListResultRow } from '@/components/shared/list-rows';
import { PageActionButton } from '@/components/shared/page-action';
import { EmptyState, type EmptyStateProps } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import { PendingRow } from '@/components/ui/pending-row';
import { TableActionsCell } from '@/components/ui/row-actions';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import type { OptimisticListItem } from '@/hooks/use-optimistic-list';
import type { CustomerListItem } from '@/lib/clients/list-page';
import { CLIENT_TYPE_LABELS, type Client } from '@/lib/jobs/types';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { cn } from '@/lib/utils';
import { ClientActionsMenu, type ClientRowActions } from './client-actions-menu';
import { CLIENT_COLUMNS } from './clients-table-frame';
import { CustomerMatchedSites } from './customer-matched-sites';

interface ClientsTableProps {
  rows: OptimisticListItem<CustomerListItem>[];
  isBusy: (clientId: string) => boolean;
  actions: ClientRowActions;
  /** Keeps its identity while neither the shown customer nor the width changes, as `memo` needs. */
  preview: RowPreview<CustomerListItem>;
}

function customerIdentity(client: Client) {
  return [client.customerNumber, client.address].filter(Boolean).join(' · ');
}

function ClientTableRow({
  client,
  isBusy,
  actions,
  preview,
}: Pick<ClientsTableProps, 'actions' | 'preview'> & {
  client: CustomerListItem;
  isBusy: boolean;
}) {
  const router = useRouter();
  const href = `/kunden/${client.id}`;
  const facts = customerIdentity(client);
  // A customer without number and address still needs something to press for the preview.
  const identity = facts || '—';
  const matched = Boolean(client.matchedSites?.length);
  return (
    <>
      <TableRow
        interactive
        open={preview.current?.id === client.id}
        className={matched ? 'group border-0' : 'group'}
        onClick={() => {
          if (!preview.preview?.(client.id)) router.push(href);
        }}
        {...rowIntentPrefetch(() => router.prefetch(href))}
      >
        <TableCell identity>
          <div className="flex items-center gap-2">
            <Link
              href={href}
              title={client.name}
              className="truncate rounded-sm font-semibold hover:underline focus-control"
              onClick={(event) => event.stopPropagation()}
            >
              {client.name}
            </Link>
            {isBusy && <InlinePending active />}
          </div>
          <div
            title={facts || undefined}
            // CSS decides, so the name has its place before the page hydrates.
            className={cn('text-xs text-muted-foreground', !facts && 'max-2xl:hidden')}
          >
            <PreviewOpener
              entry={client}
              preview={preview}
              label={`${client.name}, ${identity}`}
              // On narrow screens, target the cell because hydration can replace this button mid-press.
              className="block max-w-full truncate max-2xl:pointer-events-none"
            >
              {identity}
            </PreviewOpener>
          </div>
        </TableCell>
        <TableCell className="text-muted-foreground">{CLIENT_TYPE_LABELS[client.clientType]}</TableCell>
        <TableCell className="wrap-anywhere">
          <span className="tabular-nums">{client.phone || '—'}</span>
        </TableCell>
        <TableCell className="truncate" title={client.email ?? undefined}>
          {client.email || '—'}
        </TableCell>
        <TableActionsCell
          className={
            isBusy
              ? ''
              : 'sm:[@media(hover:hover)_and_(pointer:fine)]:opacity-0 sm:group-hover:opacity-100 group-focus-within:opacity-100'
          }
        >
          <ClientActionsMenu client={client} isBusy={isBusy} actions={actions} />
        </TableActionsCell>
      </TableRow>
      {matched && (
        <TableRow>
          <TableCell colSpan={CLIENT_COLUMNS.length}>
            <CustomerMatchedSites client={client} />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

// Search keystrokes leave the rows alone until a read, a pending write or the busy ids change.
export const ClientsTable = memo(function ClientsTable({
  rows,
  isBusy,
  actions,
  preview,
}: ClientsTableProps) {
  return (
    <>
      <ListPageRows composed>
        {rows.map(({ item: client, isOptimistic }) => (
          <div key={client.id} role="group" aria-label={client.name}>
            <ListResultRow
              title={client.name}
              {...(!isOptimistic && {
                link: { href: `/kunden/${client.id}`, 'aria-label': client.name, title: client.name },
              })}
              status={
                <span className="text-xs text-muted-foreground">{CLIENT_TYPE_LABELS[client.clientType]}</span>
              }
              subtitle={customerIdentity(client)}
              meta={
                <span className="truncate">
                  {client.phone && <span className="tabular-nums">{client.phone}</span>}
                  {client.phone && client.email && ' · '}
                  {client.email}
                  {!client.phone && !client.email && '—'}
                </span>
              }
              pending={isOptimistic}
              actions={
                !isOptimistic && (
                  <ClientActionsMenu client={client} isBusy={isBusy(client.id)} actions={actions} />
                )
              }
            >
              {client.matchedSites?.length ? (
                <div className="pb-3">
                  <CustomerMatchedSites client={client} />
                </div>
              ) : null}
            </ListResultRow>
          </div>
        ))}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list className="table-fixed">
          <ColumnsTableHeader columns={CLIENT_COLUMNS} />
          <TableBody>
            {rows.map(({ item: client, isOptimistic }) =>
              isOptimistic ? (
                <PendingRow
                  key={client.id}
                  columns={CLIENT_COLUMNS}
                  interactive
                  label="Kunde wird gespeichert"
                  cells={{
                    name: <span className="truncate font-semibold">{client.name}</span>,
                    type: CLIENT_TYPE_LABELS[client.clientType],
                    email: <span className="truncate">{client.email || '—'}</span>,
                    phone: <span className="wrap-anywhere tabular-nums">{client.phone || '—'}</span>,
                    actions: <span />,
                  }}
                />
              ) : (
                <ClientTableRow
                  key={client.id}
                  client={client}
                  isBusy={isBusy(client.id)}
                  actions={actions}
                  preview={preview}
                />
              ),
            )}
          </TableBody>
        </Table>
      </div>
    </>
  );
});

/** Why the list is empty: no match, an empty archive, or the first customer still to come. */
export function ClientsEmptyState({
  isArchivedView,
  isFiltered,
  onResetSearch,
}: {
  isFiltered: boolean;
  onResetSearch: () => void;
  isArchivedView: boolean;
}) {
  const empty: EmptyStateProps = isFiltered
    ? {
        title: 'Keine Kunden gefunden',
        reason: 'Zu deiner Suche passt kein Kunde.',
        resetLabel: 'Suche leeren',
        onReset: onResetSearch,
      }
    : isArchivedView
      ? {
          title: 'Noch keine archivierten Kunden',
          reason: 'Du hast noch keinen Kunden archiviert.',
          nextStep:
            'Archivieren geht über das Aktionsmenü eines Kunden; Aufträge und Verlauf bleiben dabei erhalten.',
        }
      : {
          title: 'Noch keine Kunden',
          reason: 'Deine Organisation hat noch keinen Kunden.',
          action: <PageActionButton variant="outline">Ersten Kunden anlegen</PageActionButton>,
        };
  // Switching between the archive instructions and the first-create button keeps the same space.
  return <EmptyState className="min-h-40" {...empty} />;
}

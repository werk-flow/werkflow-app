'use client';

import { memo, type Ref } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ListPageRows } from '@/components/shared/list-page';
import { ListResultRow } from '@/components/shared/list-rows';
import { PageActionButton } from '@/components/shared/page-action';
import { EmptyState, type EmptyStateProps } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import { PendingRow } from '@/components/ui/pending-row';
import { PlainButton } from '@/components/ui/plain-button';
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
  /** The customer beside the list. */
  previewedId?: string | undefined;
  /** Shows a customer beside the list; absent where the screen has no room for it. */
  onPreview?: ((clientId: string) => void) | undefined;
  /** The previewed row's button. */
  previewOpener?: Ref<HTMLButtonElement> | undefined;
}

function customerIdentity(client: Client) {
  return [client.customerNumber, client.address].filter(Boolean).join(' · ');
}

/** The number and address under the name. Where the list has a preview, the line opens it. */
function IdentityLine({
  client,
  previewed,
  onPreview,
  previewOpener,
}: Pick<ClientsTableProps, 'onPreview' | 'previewOpener'> & {
  client: CustomerListItem;
  previewed: boolean;
}) {
  const identity = customerIdentity(client);
  const look = 'truncate text-xs text-muted-foreground';
  if (onPreview)
    return (
      <PlainButton
        ref={previewed ? (previewOpener ?? null) : null}
        aria-label={`Vorschau: ${[client.name, identity].filter(Boolean).join(', ')}`}
        aria-pressed={previewed}
        title={identity}
        className={cn('block w-full text-left', look)}
        onClick={(event) => {
          event.stopPropagation();
          onPreview(client.id);
        }}
      >
        {identity || '—'}
      </PlainButton>
    );
  if (!identity) return null;
  return (
    <div title={identity} className={look}>
      {identity}
    </div>
  );
}

function ClientTableRow({
  client,
  isBusy,
  actions,
  previewedId,
  onPreview,
  previewOpener,
}: Omit<ClientsTableProps, 'rows' | 'isBusy'> & { client: CustomerListItem; isBusy: boolean }) {
  const router = useRouter();
  const href = `/kunden/${client.id}`;
  const matched = Boolean(client.matchedSites?.length);
  const previewed = previewedId === client.id;
  return (
    <>
      <TableRow
        interactive
        open={previewed}
        className={matched ? 'group border-0' : 'group'}
        onClick={() => (onPreview ? onPreview(client.id) : router.push(href))}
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
          <IdentityLine
            client={client}
            previewed={previewed}
            onPreview={onPreview}
            previewOpener={previewOpener}
          />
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
  ...preview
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
                  {...preview}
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

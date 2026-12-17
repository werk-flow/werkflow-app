'use client';

import { ReceiptText } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';

import { ListPagination } from '@/components/shared/list-pagination';
import { ListToolbar } from '@/components/shared/list-toolbar';
import { usePageAction } from '@/components/shared/page-action';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { RefreshButton } from '@/components/ui/refresh-button';
import { SearchInput } from '@/components/ui/search-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { InvoiceListQuery, InvoicePage } from '@/lib/invoices/list-page';
import { INVOICE_LIST_FILTERS, INVOICE_STATUS_LABELS, invoiceListFilterSchema } from '@/lib/invoices/types';
import { CreateInvoiceDialog } from './create-invoice-dialog';
import { InvoicesCards, InvoicesTable } from './invoices-list';

const ALL_STATUSES = 'alle';

/**
 * The server selects the page: status, search and count apply in the
 * database before the page boundary, and the URL owns that state. Another
 * session's change reads the page again.
 */
export function InvoicesContent({
  entries,
  total,
  hasAnyInvoice,
  waitingCount,
  query,
  isAdmin,
}: InvoicePage & { query: InvoiceListQuery; isAdmin: boolean }) {
  // The rows show customer and recipient names, which a customer edit changes.
  useRealtimeRouterRefresh({ tables: ['invoices', 'clients'] });
  const navigation = useListNavigation();
  const createDialog = usePageAction();
  // The typed text and the chosen status stay ahead of the URL while the read is under way.
  const [search, setSearch] = useState(query.search);
  const [status, setStatus] = useState(query.status ?? ALL_STATUSES);
  const shownSearch = navigation.busy ? search : query.search;
  const shownStatus = navigation.busy ? status : (query.status ?? ALL_STATUSES);

  return (
    <>
      <InvoicesToolbar
        status={shownStatus}
        search={shownSearch}
        onStatusChange={(value) => {
          setSearch(shownSearch);
          setStatus(value);
          const parsed = invoiceListFilterSchema.safeParse(value);
          navigation.navigate({ status: parsed.success ? parsed.data : null, page: 1 });
        }}
        onSearchChange={(value) => {
          setStatus(shownStatus);
          setSearch(value);
          navigation.navigate({ q: value, page: 1 }, 250);
        }}
        count={
          <span>
            {total} {total === 1 ? 'Rechnung' : 'Rechnungen'}
          </span>
        }
      >
        {isAdmin && waitingCount > 0 && <WaitingForRelease count={waitingCount} />}
      </InvoicesToolbar>
      {entries.length === 0 ? (
        hasAnyInvoice ? (
          <EmptyState
            icon={ReceiptText}
            title="Keine Rechnungen gefunden"
            reason="Zu Suche und Status passt keine Rechnung."
            onReset={() => {
              setSearch('');
              setStatus(ALL_STATUSES);
              navigation.navigate({ q: null, status: null, page: null });
            }}
          />
        ) : (
          <EmptyState
            icon={ReceiptText}
            title="Noch keine Rechnungen"
            reason="Deine Organisation hat noch keine Rechnung geschrieben."
            nextStep="Erstelle die erste über „Rechnung erstellen“."
          />
        )
      ) : (
        <>
          <InvoicesCards entries={entries} />
          <InvoicesTable entries={entries} />
        </>
      )}
      <ListPagination
        label="Rechnungen"
        page={query.page}
        total={total}
        busy={navigation.busy}
        onPageChange={(page) => navigation.navigate({ page })}
      />
      {createDialog.open && <CreateInvoiceDialog onClose={() => createDialog.setOpen(false)} />}
    </>
  );
}

/** The status filter, the search and the refresh; stacks on phones. */
function InvoicesToolbar({
  status,
  search,
  onStatusChange,
  onSearchChange,
  count,
  children,
}: {
  status: string;
  search: string;
  onStatusChange: (status: string) => void;
  onSearchChange: (search: string) => void;
  count: ReactNode;
  children?: ReactNode;
}) {
  return (
    <ListToolbar
      filters={[
        <Select key="status" value={status} onValueChange={onStatusChange}>
          <SelectTrigger className="h-8 w-full sm:w-48" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_STATUSES}>Alle Status</SelectItem>
            {INVOICE_LIST_FILTERS.map((value) => (
              <SelectItem key={value} value={value}>
                {INVOICE_STATUS_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>,
      ]}
      search={
        <>
          <SearchInput
            wrapperClassName="min-w-0 flex-1 sm:max-w-xs"
            value={search}
            onValueChange={onSearchChange}
            className="h-8"
            placeholder="Nummer, Kunde…"
            aria-label="Rechnungen durchsuchen"
          />
          <RefreshButton label="Liste aktualisieren" />
        </>
      }
      count={count}
    >
      {children}
    </ListToolbar>
  );
}

/** The Admin's hint that invoices wait for release, with the way to the release list. */
function WaitingForRelease({ count }: { count: number }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-warning-line bg-warning-soft p-3 text-sm text-warning-soft-foreground sm:flex-row sm:items-center sm:justify-between">
      <p>{count === 1 ? 'Eine Rechnung wartet' : `${count} Rechnungen warten`} auf deine Freigabe.</p>
      <Button asChild variant="outline" size="sm">
        <Link href="/rechnungen/freigabe">Zur Freigabe</Link>
      </Button>
    </div>
  );
}

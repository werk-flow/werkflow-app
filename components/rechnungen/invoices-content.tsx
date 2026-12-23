'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { PageActionButton, usePageAction } from '@/components/shared/page-action';
import type { RegionState } from '@/components/shared/section';
import { FigureMarker } from '@/components/ui/marker';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { InvoiceListQuery, InvoicePage } from '@/lib/invoices/list-page';
import { CreateInvoiceDialog } from './create-invoice-dialog';
import { InvoiceResults, type InvoiceTab } from './invoices-columns';
import { InvoiceRows } from './invoices-list';

/** Customer and work options load in the dialog, independently of the list read. */
export function InvoiceCreation() {
  const { open, setOpen } = usePageAction();
  return open ? <CreateInvoiceDialog onClose={() => setOpen(false)} /> : null;
}

function resultsFor(page: InvoicePage | null, onReset: () => void): RegionState {
  if (!page)
    return {
      kind: 'failed',
      message: 'Rechnungen konnten nicht geladen werden',
      detail: 'Du kannst weiterhin eine Rechnung erstellen.',
    };
  if (page.entries.length) return { kind: 'ready', content: <InvoiceRows entries={page.entries} /> };
  return {
    kind: 'empty',
    empty: page.hasAnyInvoice
      ? {
          title: 'Keine Rechnungen gefunden',
          reason: 'Zu Suche und Status passt keine Rechnung.',
          onReset,
        }
      : {
          title: 'Noch keine Rechnungen',
          reason: 'Deine Organisation hat noch keine Rechnung geschrieben.',
          action: <PageActionButton variant="outline">Erste Rechnung erstellen</PageActionButton>,
        },
  };
}

export function InvoicesContent({
  page,
  query,
  isAdmin,
}: {
  page: InvoicePage | null;
  query: InvoiceListQuery;
  isAdmin: boolean;
}) {
  useRealtimeRouterRefresh({ tables: ['invoices', 'clients'] });
  const navigation = useListNavigation();
  // Keep the latest text and tab together while a debounced search or a page read is pending.
  const [pending, setPending] = useState(query);
  const { search, status } = navigation.busy ? pending : query;
  const waitingCount = page?.waitingCount ?? 0;
  function changeStatus(value: InvoiceTab) {
    const next = value === 'alle' ? null : value;
    setPending({ search, status: next, page: 1 });
    navigation.navigate({ status: next, page: 1 });
  }
  return (
    <InvoiceResults
      waitingCount={waitingCount}
      {...(isAdmin && waitingCount > 0 && { figures: <ReleaseNotice count={waitingCount} /> })}
      tabs={{ value: status ?? 'alle', onChange: changeStatus }}
      search={{
        value: search,
        onChange: (value) => {
          setPending({ search: value, status, page: 1 });
          navigation.navigate({ q: value, page: 1 }, 250);
        },
      }}
      results={resultsFor(page, () => {
        setPending({ search: '', status: null, page: 1 });
        navigation.navigate({ q: null, status: null, page: null });
      })}
      {...(page && {
        pagination: {
          label: 'Rechnungen',
          page: query.page,
          total: page.total,
          busy: navigation.busy,
          onPageChange: (next) => {
            setPending(query);
            navigation.navigate({ page: next });
          },
        },
      })}
    />
  );
}

function ReleaseNotice({ count }: { count: number }) {
  return (
    <Link
      href="/rechnungen/freigabe"
      className="flex items-center gap-2 rounded-lg bg-panel px-4 py-3 text-action focus-surface"
    >
      <FigureMarker family="waiting" />
      <span className="min-w-0 flex-1">
        {count === 1 ? 'Eine Rechnung wartet' : `${count} Rechnungen warten`} auf deine Freigabe.
      </span>
      <span className="flex shrink-0 items-center gap-1 font-semibold text-primary-text hover:underline">
        Zur Freigabe
        <ChevronRight aria-hidden="true" className="size-3.5" />
      </span>
    </Link>
  );
}

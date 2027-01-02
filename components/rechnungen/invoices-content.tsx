'use client';

import { useState, type ComponentProps } from 'react';

import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPagePager } from '@/components/shared/list-page';
import { PageActionButton, usePageAction } from '@/components/shared/page-action';
import type { RowPreview } from '@/components/shared/list-preview';
import type { RegionState } from '@/components/shared/section';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { InvoiceListQuery, InvoicePage } from '@/lib/invoices/list-page';
import {
  invoiceListFilterSchema,
  INVOICE_STATUS_LABELS,
  type InvoiceListEntry,
  type InvoiceListFilter,
} from '@/lib/invoices/types';
import { CreateInvoiceDialog } from './create-invoice-dialog';
import { InvoiceResults, INVOICE_STATUS_BUTTON } from './invoices-columns';
import { InvoiceRows, WaitingInvoicesLink } from './invoices-list';
import { useInvoicePreview } from './use-invoice-preview';

/** Customer and work options load in the dialog, independently of the list read. */
export function InvoiceCreation() {
  const { open, setOpen } = usePageAction();
  return open ? <CreateInvoiceDialog onClose={() => setOpen(false)} /> : null;
}

function resultsFor(
  page: InvoicePage | null,
  preview: RowPreview<InvoiceListEntry>,
  onReset: () => void,
): RegionState {
  if (!page)
    return {
      kind: 'failed',
      message: 'Rechnungen konnten nicht geladen werden',
      detail: 'Du kannst weiterhin eine Rechnung erstellen.',
    };
  if (page.entries.length)
    return { kind: 'ready', content: <InvoiceRows entries={page.entries} preview={preview} /> };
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

type Status = InvoiceListFilter | 'alle';

/** The one filter of the list. „Zur Freigabe“ says how many invoices wait. */
function statusFilters(
  status: InvoiceListFilter | null,
  waitingCount: number,
  changeStatus: (value: Status) => void,
): ComponentProps<typeof ListFilters>['filters'] {
  return [
    {
      ...INVOICE_STATUS_BUTTON,
      value: status ? INVOICE_STATUS_LABELS[status] : INVOICE_STATUS_BUTTON.value,
      fields: (id) => (
        <Field label="Status" htmlFor={id}>
          <RadioGroup<Status>
            options={[
              { value: 'alle', label: 'Alle' },
              ...invoiceListFilterSchema.options.map((value) => ({
                value,
                label:
                  value === 'zur_freigabe' && waitingCount > 0
                    ? `${INVOICE_STATUS_LABELS[value]} (${waitingCount})`
                    : INVOICE_STATUS_LABELS[value],
              })),
            ]}
            value={status ?? 'alle'}
            onChange={changeStatus}
          />
        </Field>
      ),
      ...(status && { clear: () => changeStatus('alle') }),
    },
  ];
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
  // Keep the latest text and status together while a debounced search or a page read is pending.
  const [pending, setPending] = useState(query);
  const { search, status } = navigation.busy ? pending : query;
  const waitingCount = page?.waitingCount ?? 0;
  const { preview, detail } = useInvoicePreview(page?.entries ?? null, query);
  const changeStatus = (value: Status) => {
    const next = value === 'alle' ? null : value;
    setPending({ search, status: next, page: 1 });
    navigation.navigate({ status: next, page: 1 });
  };
  const filters = statusFilters(status, waitingCount, changeStatus);
  return (
    <InvoiceResults
      figures={isAdmin && waitingCount > 0 ? <WaitingInvoicesLink count={waitingCount} /> : null}
      phoneFilter={<ListFilterSheet filters={filters} />}
      filters={<ListFilters filters={filters} />}
      chips={<ListFilterChips filters={filters} />}
      search={{
        value: search,
        onChange: (value) => {
          setPending({ search: value, status, page: 1 });
          navigation.navigate({ q: value, page: 1 }, 250);
        },
      }}
      resetKey={`${query.status}:${query.page}:${query.search}`}
      results={resultsFor(page, preview, () => {
        setPending({ search: '', status: null, page: 1 });
        navigation.navigate({ q: null, status: null, page: null });
      })}
      detail={detail}
      pagination={
        page && (
          <ListPagePager
            label="Rechnungen"
            page={query.page}
            total={page.total}
            busy={navigation.busy}
            onPageChange={(next) => {
              setPending(query);
              navigation.navigate({ page: next });
            }}
          />
        )
      }
    />
  );
}

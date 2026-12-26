'use client';

import { useMemo, useState } from 'react';

import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { useOrganization } from '@/components/organization/organization-context';
import { ListPagePager } from '@/components/shared/list-page';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import { useRowPreview } from '@/components/shared/list-preview';
import { PageActionButton, PageActionUnavailable, usePageAction } from '@/components/shared/page-action';
import type { RegionState } from '@/components/shared/section';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { SearchableSelect } from '@/components/ui/searchable-single-select';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { OfferListQuery, OfferPage } from '@/lib/offers/list-page';
import { OFFER_STATUS_LABELS, OFFER_STATUSES, type OfferStatus } from '@/lib/offers/types';
import { OFFER_LIST } from './angebote-subpages';
import { CreateOfferDialog } from './create-offer-dialog';
import { OfferListPreview } from './offer-list-preview';
import { OFFER_FILTERS, UNFILTERED } from './offers-columns';
import { OfferRows } from './offers-rows';

const ALL_STATUSES = 'alle';
const ALL_CLIENTS = 'Alle Kunden';

const STATUS_OPTIONS = [
  { value: ALL_STATUSES, label: 'Alle Status' },
  ...OFFER_STATUSES.map((value) => ({ value, label: OFFER_STATUS_LABELS[value] })),
] satisfies { value: OfferStatus | typeof ALL_STATUSES; label: string }[];

type Narrowing = Pick<OfferListQuery, 'status' | 'search' | 'clientId'>;

/** Search, status and customer: the URL owns them, and a change shows in its first frame. */
function useOfferNarrowing(query: OfferListQuery) {
  const navigation = useListNavigation();
  // The typed text and the chosen filters stay ahead of the URL while the read is under way.
  const [requested, setRequested] = useState<Narrowing>(query);
  const shown = navigation.busy ? requested : query;
  function narrow(change: Partial<Narrowing>, delay = 0): void {
    const next = { ...shown, ...change };
    setRequested(next);
    navigation.navigate({ q: next.search, status: next.status, kunde: next.clientId, page: 1 }, delay);
  }
  return { navigation, shown, narrow };
}

/** The two filters as the button row, the phone's sheet and the chips draw them. */
function useOfferFilters(
  { status, clientId }: Narrowing,
  narrow: (change: Partial<Narrowing>) => void,
  entries: OfferPage['entries'],
) {
  // The list names its customer, and its name is newer than the picker's after a rename.
  const clientName = entries.find((entry) => entry.clientId === clientId)?.clientName;
  const known = useMemo(
    () => (clientId && clientName ? [{ value: clientId, label: clientName }] : []),
    [clientId, clientName],
  );
  const clients = useJobEntityOptions(
    { kind: 'clients', purpose: 'filter' },
    clientId ? [clientId] : [],
    known,
  );
  const client =
    clientId &&
    (clientName ?? clients.options.find((option) => option.value === clientId)?.label ?? '1 Kunde');
  return [
    {
      ...OFFER_FILTERS.status,
      value: status ? OFFER_STATUS_LABELS[status] : UNFILTERED,
      fields: (id: string) => (
        <Field label={OFFER_FILTERS.status.label} htmlFor={id}>
          <RadioGroup
            options={STATUS_OPTIONS}
            value={status ?? ALL_STATUSES}
            onChange={(value) => narrow({ status: value === ALL_STATUSES ? null : value })}
            stacked
          />
        </Field>
      ),
      ...(status && { clear: () => narrow({ status: null }) }),
    },
    {
      ...OFFER_FILTERS.client,
      value: client ?? UNFILTERED,
      fields: (id: string) => (
        <Field label={OFFER_FILTERS.client.label} htmlFor={id}>
          <SearchableSelect
            options={clients.options}
            onSearchChange={clients.onSearchChange}
            loading={clients.loading}
            loadFailure={clients.loadFailure}
            onLoadMore={clients.onLoadMore}
            id={id}
            value={clientId ?? ''}
            onChange={(value) => narrow({ clientId: value || null })}
            allowNone
            noneLabel={ALL_CLIENTS}
            placeholder={ALL_CLIENTS}
            readOnlyLabel={client || undefined}
            searchPlaceholder="Kunde suchen…"
          />
        </Field>
      ),
      ...(clientId && { clear: () => narrow({ clientId: null }) }),
    },
  ];
}

function emptyOfferResults(hasAnyOffer: boolean, clientId: string | null, reset: () => void): RegionState {
  return {
    kind: 'empty',
    empty: hasAnyOffer
      ? {
          title: 'Keine Angebote gefunden',
          reason: 'Zu Suche, Status und Kunde passt kein Angebot.',
          onReset: reset,
        }
      : {
          title: 'Noch keine Angebote',
          reason: clientId
            ? 'Für diesen Kunden gibt es noch kein Angebot. Beim Anlegen wählst du ihn aus.'
            : 'Deine Organisation hat noch kein Angebot geschrieben.',
          action: <PageActionButton variant="outline">Erstes Angebot anlegen</PageActionButton>,
        },
  };
}

const NO_ENTRIES: OfferPage['entries'] = [];

/**
 * The server selects the page: status, customer, search and count apply in the database before the
 * page boundary, and the URL owns that state. Another session's change reads the page again. `page` is
 * null when the read failed: the tools stay, and „Angebot anlegen“ hides with the list.
 */
export function OffersContent({ page, query }: { page: OfferPage | null; query: OfferListQuery }) {
  // The rows show customer and recipient names, which a customer edit changes.
  useRealtimeRouterRefresh({ tables: ['offers', 'clients'] });
  const createDialog = usePageAction();
  const entries = page?.entries ?? NO_ENTRIES;
  const { navigation, shown, narrow } = useOfferNarrowing(query);
  const filters = useOfferFilters(shown, narrow, entries);
  const { activeOrgId } = useOrganization();
  const { current, opener, preview, close } = useRowPreview(
    page && entries,
    (entry) => entry.id,
    JSON.stringify([activeOrgId, query]),
  );

  const results: RegionState = !page
    ? { kind: 'failed', message: 'Angebote konnten nicht geladen werden' }
    : entries.length > 0
      ? {
          kind: 'ready',
          content: <OfferRows entries={entries} current={current} opener={opener} preview={preview} />,
        }
      : emptyOfferResults(page.hasAnyOffer, query.clientId, () =>
          narrow({ search: '', status: null, clientId: null }),
        );
  const search = {
    ...OFFER_LIST.search,
    value: shown.search,
    onChange: (value: string) => narrow({ search: value }, 250),
  };
  const phoneFilter = <ListFilterSheet filters={filters} />;
  const buttons = <ListFilters filters={filters} />;
  const chips = <ListFilterChips filters={filters} />;
  const pagination = page && (
    <ListPagePager
      label={OFFER_LIST.title}
      page={query.page}
      total={page.total}
      busy={navigation.busy}
      onPageChange={(next) => navigation.navigate({ page: next })}
    />
  );

  return (
    <>
      {!page && <PageActionUnavailable />}
      {current ? (
        <ListContentFrame
          search={search}
          phoneFilter={phoneFilter}
          filters={buttons}
          chips={chips}
          results={results}
          pagination={pagination}
          detail={<OfferListPreview entry={current} onClose={close} />}
        />
      ) : (
        <ListContentFrame
          search={search}
          phoneFilter={phoneFilter}
          filters={buttons}
          chips={chips}
          results={results}
          pagination={pagination}
        />
      )}
      {createDialog.open && <CreateOfferDialog onClose={() => createDialog.setOpen(false)} />}
    </>
  );
}

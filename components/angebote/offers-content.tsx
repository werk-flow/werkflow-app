'use client';

import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { useOrganization } from '@/components/organization/organization-context';
import { ListPagePager } from '@/components/shared/list-page';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import { useRowPreview } from '@/components/shared/list-preview';
import { PageActionButton, PageActionUnavailable, usePageAction } from '@/components/shared/page-action';
import type { RegionState } from '@/components/shared/section';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { useClientFilter } from '@/hooks/use-client-filter';
import { useListNarrowing } from '@/hooks/use-list-narrowing';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { OfferListQuery, OfferPage } from '@/lib/offers/list-page';
import { OFFER_STATUS_LABELS, OFFER_STATUSES, type OfferStatus } from '@/lib/offers/types';
import { OFFER_LIST, UNFILTERED } from './angebote-subpages';
import { CreateOfferDialog } from './create-offer-dialog';
import { OfferListPreview } from './offer-list-preview';
import { OFFER_STATUS_FILTER } from './offers-columns';
import { OfferRows } from './offers-rows';

const ALL_STATUSES = 'alle';

const STATUS_OPTIONS = [
  { value: ALL_STATUSES, label: 'Alle Status' },
  ...OFFER_STATUSES.map((value) => ({ value, label: OFFER_STATUS_LABELS[value] })),
] satisfies { value: OfferStatus | typeof ALL_STATUSES; label: string }[];

/** The two filters as the button row, the phone's sheet and the chips draw them. */
function useOfferFilters(
  { status, clientId }: Pick<OfferListQuery, 'status' | 'clientId'>,
  narrow: ReturnType<typeof useListNarrowing<OfferStatus>>['narrow'],
  entries: OfferPage['entries'],
) {
  const client = useClientFilter(
    clientId,
    entries.find((entry) => entry.clientId === clientId)?.clientName,
    (next) => narrow({ clientId: next }),
  );
  return [
    {
      ...OFFER_STATUS_FILTER,
      value: status ? OFFER_STATUS_LABELS[status] : UNFILTERED,
      fields: (id: string) => (
        <Field label={OFFER_STATUS_FILTER.label} htmlFor={id}>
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
    client,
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
  const { busy, shown, narrow, turnPage } = useListNarrowing(query);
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
      busy={busy}
      onPageChange={turnPage}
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

'use client';

import { useState, type ReactElement } from 'react';

import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPage, ListPagePager } from '@/components/shared/list-page';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import type { EmptyStateProps } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { useGroupRead } from '@/hooks/use-group-read';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import {
  openItemListParams,
  openItemSummary,
  type OpenItemFigures,
  type OpenItem,
  type OpenItemListQuery,
  type OpenItemPage,
} from '@/lib/invoices/open-items';
import { OPEN_ITEMS_HEAD } from './invoice-area';
import { PaymentDialog } from './open-item-payment';
import { OpenItemRows } from './open-items-list';
import {
  OpenItemFigureCells,
  openItemFilterButtons,
  OpenItemRowsSkeleton,
  OpenItemsFrame,
  type OpenItemsChange,
} from './open-items-parts';

const SIDES = [
  { value: 'customer', label: 'Kunden' },
  { value: 'supplier', label: 'Lieferanten' },
] as const;
const DEADLINES = [
  { value: 'all', label: 'Alle' },
  { value: 'overdue', label: 'Überfällig' },
] as const;

function openItemFilters(query: OpenItemListQuery, change: OpenItemsChange) {
  const { side, deadline } = openItemFilterButtons(query);
  return [
    {
      ...side,
      fields: (id: string) => (
        <Field label={side.label} htmlFor={id}>
          <RadioGroup options={SIDES} value={query.side} onChange={(value) => change({ side: value })} />
        </Field>
      ),
      ...(side.active && { clear: () => change({ side: 'customer' }) }),
    },
    {
      ...deadline,
      fields: (id: string) => (
        <Field label={deadline.label} htmlFor={id}>
          <RadioGroup
            options={DEADLINES}
            value={query.overdueOnly ? 'overdue' : 'all'}
            onChange={(value) => change({ overdueOnly: value === 'overdue' })}
          />
        </Field>
      ),
      ...(deadline.active && { clear: () => change({ overdueOnly: false }) }),
    },
  ];
}

function emptyStateOf(
  page: OpenItemPage,
  query: OpenItemListQuery,
  change: OpenItemsChange,
): EmptyStateProps {
  const customer = page.side === 'customer';
  if (query.search.trim())
    return {
      title: 'Keine offenen Posten gefunden',
      reason: 'Zu Suche und Filtern passt kein offener Posten.',
      // The side stays: it is the list the person chose, not what narrows it.
      onReset: () => change({ search: '', overdueOnly: false }),
    };
  if (!page.hasAny)
    return customer
      ? {
          title: 'Noch keine offenen Posten',
          reason: 'Sobald du eine Rechnung ausstellst, steht sie hier, bis sie bezahlt ist.',
          done: true,
        }
      : {
          title: 'Noch keine offenen Posten',
          reason: 'Es gibt noch keine freigegebenen Rechnungen von Lieferanten.',
          done: true,
        };
  if (query.overdueOnly)
    return {
      title: 'Nichts überfällig',
      reason: customer
        ? 'Keine Rechnung an Kunden ist überfällig.'
        : 'Keine freigegebene Lieferantenrechnung ist überfällig.',
      onReset: () => change({ overdueOnly: false }),
      resetLabel: 'Alle anzeigen',
    };
  return {
    title: 'Keine offenen Posten',
    reason: customer
      ? 'Bei Rechnungen an Kunden ist nichts mehr offen.'
      : 'Bei freigegebenen Lieferantenrechnungen ist nichts mehr offen.',
    done: true,
  };
}

function resultsOf(
  { shown: page, stale }: ReturnType<typeof useGroupRead<OpenItemPage>>,
  query: OpenItemListQuery,
  change: OpenItemsChange,
  onOpen: (item: OpenItem) => void,
): RegionState {
  if (!page) return { kind: 'failed', message: 'Offene Posten konnten nicht geladen werden' };
  const results: RegionState =
    page.items.length > 0
      ? { kind: 'ready', content: <OpenItemRows page={page} onOpen={onOpen} /> }
      : { kind: 'empty', empty: emptyStateOf(page, query, change) };
  if (!stale.stale) return results;
  return {
    kind: 'ready',
    content: (
      <StaleRegion stale onRetry={stale.onRetry}>
        <RegionContent state={results} />
      </StaleRegion>
    ),
  };
}

/** Each of the two reads fails on its own; null is a failed one. */
export function OpenItemsContent({
  page: pageRead,
  figures: figuresRead,
  query,
}: {
  page: OpenItemPage | null;
  figures: OpenItemFigures | null;
  query: OpenItemListQuery;
}): ReactElement {
  useOpenItemsRefresh();
  const [payment, setPayment] = useState<OpenItem | null>(null);
  const queryKey = `${query.side}:${query.overdueOnly}:${query.page}:${query.search}`;
  const rows = useGroupRead(pageRead, queryKey);
  const page = rows.shown;
  const { shown: figures, stale: figuresStatus } = useGroupRead(figuresRead);
  const navigation = useListNavigation();
  // The controls keep the latest choice while its read is pending; the rows stay those of the read before.
  const [pending, setPending] = useState(query);
  const shown = navigation.busy ? pending : query;
  const change: OpenItemsChange = (changes, delay = 0) => {
    const next = { ...shown, page: 1, ...changes };
    setPending(next);
    navigation.navigate(openItemListParams(next), delay);
  };
  // One side's rows never stand under the other side's name.
  const otherSide = shown.side !== query.side;
  const filters = openItemFilters(shown, change);
  const cells = figures && <OpenItemFigureCells figures={figures} onOpen={change} />;
  return (
    <ListPage
      title={OPEN_ITEMS_HEAD.title}
      nav={OPEN_ITEMS_HEAD.nav}
      phoneRefresh={OPEN_ITEMS_HEAD.phoneRefresh}
      summary={figures ? openItemSummary(query.side, figures[query.side]) : ''}
    >
      <OpenItemsFrame
        query={shown}
        onChange={change}
        phoneFilter={<ListFilterSheet filters={filters} />}
        filters={<ListFilters filters={filters} />}
        chips={<ListFilterChips filters={filters} />}
        // Without either read the list's own failure says it once; its retry reads both again.
        figures={
          figuresStatus.stale ? (
            <StaleRegion stale onRetry={figuresStatus.onRetry}>
              {cells}
            </StaleRegion>
          ) : (
            (cells ?? (page && <RegionLoadError title="Die Summen konnten nicht geladen werden" />))
          )
        }
        resetKey={queryKey}
        results={
          otherSide
            ? { kind: 'loading', skeleton: <OpenItemRowsSkeleton side={shown.side} /> }
            : resultsOf(rows, query, change, setPayment)
        }
        pagination={
          page &&
          !otherSide && (
            <ListPagePager
              label="Offene Posten"
              page={page.page}
              total={page.total}
              busy={navigation.busy}
              onPageChange={(next) => change({ page: next })}
            />
          )
        }
      />
      {payment && <PaymentDialog item={payment} onClose={() => setPayment(null)} />}
    </ListPage>
  );
}

function useOpenItemsRefresh() {
  useRealtimeRouterRefresh({
    tables: [
      'invoices',
      'clients',
      'inventory_suppliers',
      // A payment, a set-off, and a supplier invoice's decision or expected credit.
      'open_item_signals',
      'organization_members',
      'employee_records',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    ],
  });
}

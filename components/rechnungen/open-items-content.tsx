'use client';

import { useState, type ReactElement } from 'react';

import { ListPagePager } from '@/components/shared/list-page';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { RegionState } from '@/components/shared/section';
import type { EmptyStateProps } from '@/components/ui/empty-state';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import {
  openItemListParams,
  type OpenItemFigures,
  type OpenItemListQuery,
  type OpenItemPage,
} from '@/lib/invoices/open-items';
import { OpenItemRows } from './open-items-list';
import { OpenItemFigureCells, OpenItemRowsSkeleton, OpenItemsFrame } from './open-items-parts';

type Change = (changes: Partial<OpenItemListQuery>, delay?: number) => void;

function emptyStateOf(page: OpenItemPage, query: OpenItemListQuery, change: Change): EmptyStateProps {
  const customer = page.side === 'customer';
  if (query.search)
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
        ? 'Kein Kunde ist mit einer Zahlung im Verzug.'
        : 'Keine Rechnung eines Lieferanten ist überfällig.',
      onReset: () => change({ overdueOnly: false }),
      resetLabel: 'Alle anzeigen',
    };
  return {
    title: 'Keine offenen Posten',
    reason: customer
      ? 'Alle Rechnungen an Kunden sind bezahlt.'
      : 'Alle freigegebenen Rechnungen von Lieferanten sind bezahlt.',
    done: true,
  };
}

function resultsOf(page: OpenItemPage | null, query: OpenItemListQuery, change: Change): RegionState {
  if (!page) return { kind: 'failed', message: 'Offene Posten konnten nicht geladen werden' };
  return page.items.length > 0
    ? { kind: 'ready', content: <OpenItemRows page={page} /> }
    : { kind: 'empty', empty: emptyStateOf(page, query, change) };
}

/** Each of the two reads fails on its own; null is a failed one. */
export function OpenItemsContent({
  page,
  figures,
  query,
}: {
  page: OpenItemPage | null;
  figures: OpenItemFigures | null;
  query: OpenItemListQuery;
}): ReactElement {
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
  const navigation = useListNavigation();
  // The controls keep the latest choice while its read is pending; the rows stay those of the read before.
  const [pending, setPending] = useState(query);
  const shown = navigation.busy ? pending : query;
  const change: Change = (changes, delay = 0) => {
    const next = { ...shown, page: 1, ...changes };
    setPending(next);
    navigation.navigate(openItemListParams(next), delay);
  };
  // One side's rows never stand under the other side's name.
  const otherSide = shown.side !== query.side;
  return (
    <OpenItemsFrame
      query={shown}
      onChange={change}
      // Without either read the list's own failure says it once; its retry reads both again.
      {...(figures && { figures: <OpenItemFigureCells figures={figures} onOpen={change} /> })}
      {...(!figures &&
        page && { figures: <RegionLoadError title="Die Summen konnten nicht geladen werden" /> })}
      resetKey={`${shown.side}:${query.overdueOnly}:${query.page}:${query.search}`}
      results={
        otherSide
          ? { kind: 'loading', skeleton: <OpenItemRowsSkeleton side={shown.side} /> }
          : resultsOf(page, query, change)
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
  );
}

'use client';

import { CalendarClock, UsersRound } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { ListFigures } from '@/components/shared/list-figures';
import { ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListContentFrame, ListPageRows, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { formatWholeEuros } from '@/lib/document-rendering/format';
import {
  parseOpenItemListQuery,
  type OpenItemFigures,
  type OpenItemListQuery,
  type OpenItemSide,
} from '@/lib/invoices/open-items';
import { OPEN_ITEMS_HEAD } from './invoice-area';

// The frame of „Offene Posten“, which the list and its skeleton share.

/** Both filter buttons as the address sets them. What they open lives with the list, so the skeleton stays without it. */
export function openItemFilterButtons({ side, overdueOnly }: OpenItemListQuery) {
  return {
    side: {
      label: 'Offen bei',
      icon: UsersRound,
      value: side === 'supplier' ? 'Lieferanten' : 'Kunden',
      active: side === 'supplier',
    },
    deadline: {
      label: 'Frist',
      icon: CalendarClock,
      value: overdueOnly ? 'Überfällig' : 'Alle',
      active: overdueOnly,
    },
  };
}

const twoLines = (first: string, second: string) => (
  <div className="grid gap-1 py-0.5">
    <Skeleton className={`h-4 ${first}`} />
    <Skeleton className={`h-3 ${second}`} />
  </div>
);

function openItemColumns(side: OpenItemSide): readonly SkeletonColumn[] {
  return [
    {
      id: 'party',
      header: side === 'customer' ? 'Kunde' : 'Lieferant',
      skeleton: twoLines('w-2/3', 'w-1/3'),
    },
    {
      id: 'number',
      header: 'Rechnungsnummer',
      className: 'w-40 lg:w-48',
      skeleton: <Skeleton className="h-4 w-24" />,
    },
    { id: 'deadline', header: 'Frist', className: 'w-52', skeleton: twoLines('w-20', 'w-28') },
    { id: 'open', header: 'Offen', className: 'w-32 lg:w-40', numeric: true },
  ];
}

export function OpenItemTable({ side, children }: { side: OpenItemSide; children: ReactNode }): ReactElement {
  return (
    <div className="hidden md:block">
      {/* A supplier's rows hold no control, so the table itself takes the focus where it has to scroll. */}
      <Table list {...(side === 'supplier' && { scrollLabel: 'Offene Posten' })}>
        <ColumnsTableHeader columns={openItemColumns(side)} />
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

/** The controls change part of the query. A delay waits for the rest of a typed word. */
export type OpenItemsChange = (changes: Partial<OpenItemListQuery>, delay?: number) => void;

/** The four sums, each the way to exactly its list; without figures the same cells while they load. */
export function OpenItemFigureCells({
  figures,
  onOpen,
}: {
  figures?: OpenItemFigures;
  onOpen?: OpenItemsChange;
}): ReactElement {
  const cell = (label: string, side: OpenItemSide, overdueOnly: boolean) => {
    const figure = figures?.[side];
    return {
      label,
      value: formatWholeEuros((overdueOnly ? figure?.overdueCents : figure?.openCents) ?? 0),
      action: { label: 'Anzeigen', onClick: () => onOpen?.({ side, overdueOnly, search: '' }) },
      ...(overdueOnly && figure && figure.overdueCount > 0 && { family: 'problem' as const }),
    };
  };
  return (
    <ListFigures
      loading={!figures}
      items={[
        cell('Offen bei Kunden', 'customer', false),
        cell('Kunden, überfällig', 'customer', true),
        cell('Offen bei Lieferanten', 'supplier', false),
        cell('Lieferanten, überfällig', 'supplier', true),
      ]}
    />
  );
}

type Content = ComponentProps<typeof ListContentFrame>;

/** The figures, the search with both filters and the results. */
export function OpenItemsFrame({
  query,
  onChange,
  ...content
}: Omit<Content, 'search' | 'tabs'> & {
  /** What the controls show. */
  query: OpenItemListQuery;
  /** Missing while the page loads. */
  onChange?: OpenItemsChange;
}): ReactElement {
  return (
    <ListContentFrame
      search={{
        label: 'Offene Posten durchsuchen',
        placeholder: query.side === 'supplier' ? 'Nummer, Lieferant…' : 'Nummer, Kunde…',
        refresh: 'Liste aktualisieren',
        ...(onChange
          ? { value: query.search, onChange: (search: string) => onChange({ search }, 250) }
          : { loading: true }),
      }}
      {...content}
    />
  );
}

/** The rows of one side while they are read. */
export function OpenItemRowsSkeleton({ side }: { side: OpenItemSide }): ReactElement {
  return (
    <div role="status" aria-label="Offene Posten werden geladen">
      <ListPageRows composed>
        {Array.from({ length: 6 }, (_, index) => (
          <ListResultSkeleton
            key={index}
            status={<span className="h-5 w-20" />}
            meta={<span className="h-4" />}
          />
        ))}
      </ListPageRows>
      <OpenItemTable side={side}>
        <SkeletonRows columns={openItemColumns(side)} interactive={side === 'customer'} />
      </OpenItemTable>
    </div>
  );
}

/** Below the head while the page loads. The address says which side it opens, so nothing changes its place. */
export function OpenItemsListSkeleton(): ReactElement {
  const query = parseOpenItemListQuery(Object.fromEntries(useSearchParams()));
  const buttons = Object.values(openItemFilterButtons(query));
  const filters = buttons.map((button) => ({ ...button, fields: () => null }));
  const active = buttons.filter((button) => button.active);
  return (
    <OpenItemsFrame
      query={query}
      phoneFilter={<ListFilterSheet loading filters={filters} />}
      filters={<ListFilters loading filters={filters} />}
      chips={
        active.length > 0 && (
          <div className="mt-3 mb-3 flex flex-wrap items-center gap-2">
            {active.map(({ label, value }) => (
              <ButtonSkeleton key={label} size="sm">
                {label}: {value}
              </ButtonSkeleton>
            ))}
          </div>
        )
      }
      figures={<OpenItemFigureCells />}
      results={{ kind: 'loading', skeleton: <OpenItemRowsSkeleton side={query.side} /> }}
    />
  );
}

export function OpenItemsPageSkeleton(): ReactElement {
  return (
    <ListPageSkeleton {...OPEN_ITEMS_HEAD} summary={null}>
      <OpenItemsListSkeleton />
    </ListPageSkeleton>
  );
}

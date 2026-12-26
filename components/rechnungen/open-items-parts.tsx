'use client';

import { CalendarClock, UsersRound } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { ListFigures } from '@/components/shared/list-figures';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListContentFrame, ListPageRows, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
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

const SIDES = [
  { value: 'customer', label: 'Kunden' },
  { value: 'supplier', label: 'Lieferanten' },
] as const satisfies readonly { value: OpenItemSide; label: string }[];
const DEADLINES = [
  { value: 'all', label: 'Alle' },
  { value: 'overdue', label: 'Überfällig' },
] as const;

const twoLines = (first: string, second: string) => (
  <div className="grid gap-1 py-0.5">
    <Skeleton className={`h-4 ${first}`} />
    <Skeleton className={`h-3 ${second}`} />
  </div>
);

export function openItemColumns(side: OpenItemSide): readonly SkeletonColumn[] {
  return [
    {
      id: 'party',
      header: side === 'customer' ? 'Kunde' : 'Lieferant',
      skeleton: twoLines('w-2/3', 'w-1/3'),
    },
    {
      id: 'number',
      header: 'Rechnungsnummer',
      className: 'w-40 lg:w-46',
      skeleton: <Skeleton className="h-4 w-24" />,
    },
    { id: 'deadline', header: 'Frist', className: 'w-50 lg:w-56', skeleton: twoLines('w-20', 'w-28') },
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
type Change = (changes: Partial<OpenItemListQuery>, delay?: number) => void;

function filtersOf({ side, overdueOnly }: OpenItemListQuery, onChange: Change) {
  const deadline = overdueOnly ? 'overdue' : 'all';
  const [customers, suppliers] = SIDES;
  const [all, overdue] = DEADLINES;
  return [
    {
      label: 'Offen bei',
      icon: UsersRound,
      value: side === 'supplier' ? suppliers.label : customers.label,
      fields: (id: string) => (
        <Field label="Offen bei" htmlFor={id}>
          <RadioGroup options={SIDES} value={side} onChange={(value) => onChange({ side: value })} />
        </Field>
      ),
      ...(side === 'supplier' && { clear: () => onChange({ side: 'customer' }) }),
    },
    {
      label: 'Frist',
      icon: CalendarClock,
      value: overdueOnly ? overdue.label : all.label,
      fields: (id: string) => (
        <Field label="Frist" htmlFor={id}>
          <RadioGroup
            options={DEADLINES}
            value={deadline}
            onChange={(value) => onChange({ overdueOnly: value === 'overdue' })}
          />
        </Field>
      ),
      ...(overdueOnly && { clear: () => onChange({ overdueOnly: false }) }),
    },
  ];
}

/** The four sums, each the way to exactly its list; without figures the same cells while they load. */
export function OpenItemFigureCells({
  figures,
  onOpen,
}: {
  figures?: OpenItemFigures;
  onOpen?: Change;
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

/** The figures, the search with both filters and the results. `query` is what the controls show. */
export function OpenItemsFrame({
  query,
  onChange,
  ...content
}: Pick<Content, 'results' | 'resetKey' | 'pagination' | 'figures'> & {
  query: OpenItemListQuery;
  /** Missing while the page loads. */
  onChange?: Change;
}): ReactElement {
  const filters = filtersOf(query, onChange ?? (() => undefined));
  const loading = !onChange;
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
      phoneFilter={<ListFilterSheet filters={filters} loading={loading} />}
      filters={<ListFilters filters={filters} loading={loading} />}
      chips={<ListFilterChips filters={filters} />}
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
  return (
    <OpenItemsFrame
      query={query}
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

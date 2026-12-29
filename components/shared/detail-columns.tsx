import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * The column layouts of the detail pages, by the width of the page content
 * (a `detail` size container), never by the screen: the app sidebar takes
 * 256 px, so a screen breakpoint turned columns on where they did not fit
 * (the service case and equipment details showed a 380 px main column at
 * 1024 px, UI audit of 2026-10-15). A detail page and its loading skeleton
 * name the same layout, so the skeleton switches where the page switches
 * (`lib/ui/detail-columns.test.ts`). Column tracks are `minmax(0, …)`, so a
 * long name cannot widen them, and the grid breaks a long word anywhere, so
 * it cannot stick out of its card either. A table keeps normal wrapping.
 */
const DETAIL_COLUMN_LAYOUTS = {
  record: 'record-columns items-start gap-6',
  standard: 'record-columns record-standard items-start text-sm',
  field:
    'items-start gap-x-9 text-sm @max-4xl/detail:gap-y-5.5 @4xl/detail:grid-cols-[minmax(0,1fr)_18.75rem] @7xl/detail:grid-cols-[minmax(0,1fr)_25rem] @7xl/detail:grid-rows-[auto_auto_auto_1fr] @7xl/detail:gap-x-12',
  /** Two equal columns from a 56rem content width: the job detail. */
  halves: 'gap-6 @4xl/detail:grid-cols-2',
  /** Facts beside a wider work column from 56rem: the project detail. */
  'facts-and-work': 'gap-6 @4xl/detail:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]',
  /** Cards beside a wide history table from 80rem: the customer and member details. */
  'cards-and-table': 'gap-6 @7xl/detail:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]',
  /** A main column beside a 20rem side column from 56rem: the service case. */
  'main-and-aside': 'gap-6 @4xl/detail:grid-cols-[minmax(0,1fr)_20rem]',
  /** A main column beside a side column of at least 18rem from 56rem: the installed equipment. */
  'main-and-wide-aside': 'gap-6 @4xl/detail:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]',
  /** A card grid, two from 48rem and three from 80rem: the personnel record. */
  cards: 'gap-6 @3xl/detail:grid-cols-2 @7xl/detail:grid-cols-3',
} as const;

// The first two work sections share a row only when the visit has room for both.
export const FIELD_RECORD = {
  body: 'max-w-410 px-4 pb-7 wrap-anywhere sm:px-6 md:px-8 md:pt-7 md:pb-10 2xl:px-10 2xl:pt-8',
  visit: 'col-start-[-2] row-start-1 min-w-0',
  quick: 'mt-3.5 md:mt-3',
  facts: 'border-l pl-7 @7xl/detail:pl-9',
  factRow: 'min-[72rem]:border-l min-[72rem]:pl-7 min-[72rem]:pt-5.5 @7xl/detail:pl-9',
  work: '@7xl/detail:order-first @7xl/detail:row-span-4 @7xl/detail:grid @7xl/detail:grid-cols-2 @7xl/detail:gap-x-12',
  strip: 'col-span-full min-w-0',
  steps: 'min-w-0 mt-6.5 md:mt-5.5 @7xl/detail:mt-7',
};

export type DetailColumnLayout = keyof typeof DETAIL_COLUMN_LAYOUTS;

export const DETAIL_CONTAINER = '@container/detail';

/** A first-view skeleton can use the same tracks without constructing every column. */
export function detailGridClass(layout: DetailColumnLayout) {
  return cn('grid grid-cols-1 wrap-anywhere', DETAIL_COLUMN_LAYOUTS[layout]);
}

/** The `detail` size container and the column grid of a detail page or its skeleton. */
export function DetailColumns({ layout, children }: { layout: DetailColumnLayout; children: ReactNode }) {
  return (
    <div className={DETAIL_CONTAINER}>
      <div className={detailGridClass(layout)}>{children}</div>
    </div>
  );
}

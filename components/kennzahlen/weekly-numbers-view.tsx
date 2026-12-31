import { ChartColumn } from 'lucide-react';
import type { ReactElement } from 'react';

import { NumberTable } from '@/components/shared/number-table';
import { EmptyState } from '@/components/ui/empty-state';
import { KindIcon } from '@/components/ui/kind-icon';
import {
  hasNoNumbers,
  WEEKLY_NUMBER_SECTIONS,
  weekLabel,
  type WeeklyNumbers,
} from '@/lib/weekly-numbers/format';

/** The weeks side by side, the running week first, so it stays next to the labels. */
export function WeeklyNumbersTable({
  weeks,
  loading = false,
}: {
  /** Oldest first, as the reader returns them. */
  weeks: readonly WeeklyNumbers[];
  /** Draws the weeks unseen, as the placeholders of the real ones. */
  loading?: boolean;
}): ReactElement {
  const newestFirst = weeks.toReversed();
  return (
    <NumberTable
      label="Wochenzahlen der letzten 12 Wochen"
      rowHeader="Kennzahl"
      loading={loading}
      periods={newestFirst.map((week, index) => ({
        ...weekLabel(week),
        id: week.weekStart,
        running: index === 0,
      }))}
      groups={WEEKLY_NUMBER_SECTIONS.map(({ rows, ...section }) => ({
        ...section,
        rows: rows.map(({ cell, ...row }) => ({ ...row, cells: newestFirst.map(cell) })),
      }))}
    />
  );
}

/**
 * The company's weekly numbers. Every number counts the whole organization;
 * the view has no person, filter or drill-down.
 */
export function WeeklyNumbersView({ weeks }: { weeks: readonly WeeklyNumbers[] }): ReactElement {
  if (hasNoNumbers(weeks)) {
    return (
      <>
        <KindIcon action={ChartColumn} />
        <EmptyState
          title="Noch keine Wochenzahlen"
          reason="Die Zahlen entstehen aus Anfragen, Aufträgen, Übergaben und Zeiten, und davon gibt es noch nichts."
          nextStep="Sobald dein Team in WerkFlow arbeitet, erscheint hier jede Woche."
        />
      </>
    );
  }
  return <WeeklyNumbersTable weeks={weeks} />;
}

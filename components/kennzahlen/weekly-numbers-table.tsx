import type { ReactElement } from 'react';

import { NumberTable } from '@/components/shared/number-table';
import { WEEKLY_NUMBER_SECTIONS, weekLabel, type WeeklyNumbers } from '@/lib/weekly-numbers/format';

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

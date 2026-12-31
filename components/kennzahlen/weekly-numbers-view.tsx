import { ChartColumn } from 'lucide-react';
import type { ReactElement } from 'react';

import { WeeklyNumbersTable } from '@/components/kennzahlen/weekly-numbers-table';
import { EmptyState } from '@/components/ui/empty-state';
import { KindIcon } from '@/components/ui/kind-icon';
import { hasNoNumbers, type WeeklyNumbers } from '@/lib/weekly-numbers/format';

/**
 * The company's weekly numbers. Every number counts the whole organization;
 * the view has no person, filter or drill-down. Only the server renders it: the browser's loading view takes
 * the table alone, because the icon would split a script of the app shell (docs/technical/performance.md).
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

import type { ReactElement } from 'react';

import { WeeklyNumbersView } from '@/components/kennzahlen/weekly-numbers-view';
import { KENNZAHLEN_HEADER, KENNZAHLEN_SUBTITLE } from '@/components/loading-states/kennzahlen-page-skeleton';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { weeksScope, type WeeklyNumbers } from '@/lib/weekly-numbers/format';

/**
 * The page once its read answered; `weeks` is null after a failed one, which keeps the heading and offers
 * the retry in the numbers' place. The retry is the shared `RegionLoadError`: a client component of this
 * page's own regroups the start-up chunks of every route (werk-flow/werkflow-app#496).
 */
export function WeeklyNumbersPage({ weeks }: { weeks: readonly WeeklyNumbers[] | null }): ReactElement {
  return (
    <ListPage
      title={KENNZAHLEN_HEADER.title}
      back={KENNZAHLEN_HEADER.back}
      summary={weeksScope(weeks ?? []) ?? KENNZAHLEN_SUBTITLE}
    >
      <ListPageContent
        results={
          weeks
            ? { kind: 'ready', content: <WeeklyNumbersView weeks={weeks} /> }
            : { kind: 'failed', message: 'Die Wochenzahlen konnten nicht geladen werden' }
        }
      />
    </ListPage>
  );
}

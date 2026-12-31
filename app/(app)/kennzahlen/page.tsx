import { redirect } from 'next/navigation';

import { WeeklyNumbersView } from '@/components/kennzahlen/weekly-numbers-view';
import { KENNZAHLEN_SUBTITLE, KENNZAHLEN_TITLE } from '@/components/loading-states/kennzahlen-page-skeleton';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { resolvePageMembership } from '@/lib/org/page-context';
import { weeksScope } from '@/lib/weekly-numbers/format';
import { readWeeklyOutcomeNumbers } from '@/lib/weekly-numbers/reads';
import { canAdminister } from '@/lib/org/can-administer';

// Only Admin sees the company's weekly numbers (werk-flow/werkflow-planning#278).
// Büro and field workers go to the dashboard before any read; the reader
// checks the Admin again.
export default async function KennzahlenPage() {
  const { membership } = await resolvePageMembership();

  if (!membership) {
    return (
      <ListPage title={KENNZAHLEN_TITLE}>
        <p className="text-muted-foreground">Bitte wähle zuerst eine Organisation aus.</p>
      </ListPage>
    );
  }
  if (!canAdminister(membership.role)) redirect('/dashboard');

  const result = await readWeeklyOutcomeNumbers();
  if (!result.success) {
    // Only a failed read of the numbers may be tried again in place. A caller the reader refuses sees no page.
    if (result.error !== 'load_failed') throw new Error(`Failed to load weekly numbers: ${result.error}`);
    // The retry is the shared `RegionLoadError`: a client component of this page's own regroups the
    // start-up chunks of every route (werk-flow/werkflow-app#496).
    return (
      <ListPage title={KENNZAHLEN_TITLE} summary={KENNZAHLEN_SUBTITLE}>
        <ListPageContent
          results={{ kind: 'failed', message: 'Die Wochenzahlen konnten nicht geladen werden' }}
        />
      </ListPage>
    );
  }

  return (
    <ListPage title={KENNZAHLEN_TITLE} summary={weeksScope(result.weeks) ?? KENNZAHLEN_SUBTITLE}>
      <ListPageContent results={{ kind: 'ready', content: <WeeklyNumbersView weeks={result.weeks} /> }} />
    </ListPage>
  );
}

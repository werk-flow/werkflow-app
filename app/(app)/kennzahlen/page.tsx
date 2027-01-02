import { redirect } from 'next/navigation';

import { WeeklyNumbersPage } from '@/components/kennzahlen/weekly-numbers-page';
import { KENNZAHLEN_HEADER } from '@/components/loading-states/kennzahlen-page-skeleton';
import { ListPage } from '@/components/shared/list-page';
import { resolvePageMembership } from '@/lib/org/page-context';
import { readWeeklyOutcomeNumbers } from '@/lib/weekly-numbers/reads';
import { canAdminister } from '@/lib/org/can-administer';

// Only Admin sees the company's weekly numbers (werk-flow/werkflow-planning#278).
// Büro and field workers go to the dashboard before any read; the reader
// checks the Admin again.
export default async function KennzahlenPage() {
  const { membership } = await resolvePageMembership();

  if (!membership) {
    return (
      <ListPage title={KENNZAHLEN_HEADER.title} back={KENNZAHLEN_HEADER.back}>
        <p className="text-muted-foreground">Bitte wähle zuerst eine Organisation aus.</p>
      </ListPage>
    );
  }
  if (!canAdminister(membership.role)) redirect('/dashboard');

  const result = await readWeeklyOutcomeNumbers();
  if (result.success) return <WeeklyNumbersPage weeks={result.weeks} />;
  // Only a failed read of the numbers may be tried again in place. A caller the reader refuses sees no page.
  if (result.error !== 'load_failed') throw new Error(`Failed to load weekly numbers: ${result.error}`);
  return <WeeklyNumbersPage weeks={null} />;
}

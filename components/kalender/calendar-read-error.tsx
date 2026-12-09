import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { CalendarPageRead } from './calendar-page-read';

/**
 * The calendar's place when its first render could not read the caller's view,
 * the members or the window, with a retry. `embedded`: inside a page that owns the body,
 * as the office's start page.
 */
export function CalendarReadError({
  kind,
  embedded = false,
}: {
  kind: Exclude<CalendarPageRead['kind'], 'ready'>;
  embedded?: boolean;
}) {
  // Every failure keeps the calendar's title, on the office start the page's level-one heading.
  const failure =
    kind === 'preferences_failed' ? (
      <RegionLoadError>
        Deine Kalenderansicht konnte nicht geladen werden. Bitte versuche es erneut.
      </RegionLoadError>
    ) : (
      <RegionLoadError title="Der Kalender konnte nicht geladen werden">
        {kind === 'members_failed'
          ? 'Die Mitarbeiterliste ist gerade nicht erreichbar. Versuche es in einem Moment erneut.'
          : 'Die Termine und Arbeitszeiten sind gerade nicht erreichbar. Versuche es in einem Moment erneut.'}
      </RegionLoadError>
    );
  return (
    <PageShell>
      <PageHeader title="Kalender" />
      {embedded ? <div className="p-4 sm:p-6">{failure}</div> : <PageBody>{failure}</PageBody>}
    </PageShell>
  );
}

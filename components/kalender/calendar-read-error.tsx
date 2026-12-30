import { CalendarNotice } from '@/components/shared/calendar-page';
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
  return (
    <CalendarNotice embedded={embedded}>
      {kind === 'preferences_failed' ? (
        <RegionLoadError title="Deine Kalenderansicht konnte nicht geladen werden" />
      ) : (
        <RegionLoadError title="Der Kalender konnte nicht geladen werden">
          {kind === 'members_failed'
            ? 'Die Mitarbeiterliste ist gerade nicht erreichbar.'
            : 'Die Termine und Arbeitszeiten sind gerade nicht erreichbar.'}
        </RegionLoadError>
      )}
    </CalendarNotice>
  );
}

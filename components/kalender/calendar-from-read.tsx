'use client';

import { useContext } from 'react';

import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { CalendarContainer } from './calendar-container';
import type { CalendarPageRead } from './calendar-page-read';
import { EmbeddedCalendarContext } from './embedded-calendar-context';

/**
 * The calendar from its first render's read (`readCalendarPage`), or the
 * failure that kept it from rendering, with a retry. `/kalender` and the
 * office's start page render it.
 */
export function CalendarFromRead({ read }: { read: CalendarPageRead }): React.JSX.Element {
  const embedded = useContext(EmbeddedCalendarContext);
  if (read.kind === 'ready') return <CalendarContainer {...read.props} />;
  if (read.kind === 'members_failed') {
    return (
      <RegionLoadError title="Der Kalender konnte nicht geladen werden">
        Die Mitarbeiterliste ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
      </RegionLoadError>
    );
  }
  const failure = (
    <RegionLoadError>
      Deine Kalenderansicht konnte nicht geladen werden. Bitte versuche es erneut.
    </RegionLoadError>
  );
  return (
    <PageShell>
      <PageHeader title="Kalender" />
      {embedded ? <div className="p-4 sm:p-6">{failure}</div> : <PageBody>{failure}</PageBody>}
    </PageShell>
  );
}

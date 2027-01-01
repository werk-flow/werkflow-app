'use client';

import { CalendarNotice } from '@/components/shared/calendar-page';
import { CalendarRetry } from '@/components/shared/calendar-plan';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import type { CalendarPageRead } from './calendar-page-read';

export function CalendarReadError({
  kind,
  embedded = false,
}: {
  kind: Exclude<CalendarPageRead['kind'], 'ready'>;
  embedded?: boolean;
}) {
  const { refresh, isPending } = useRouterRefresh();
  return (
    <CalendarNotice embedded={embedded}>
      <CalendarRetry
        title={
          kind === 'preferences_failed'
            ? 'Deine Kalenderansicht konnte nicht geladen werden'
            : 'Der Kalender konnte nicht geladen werden'
        }
        onRetry={refresh}
        retryPending={isPending}
      >
        {kind === 'members_failed'
          ? 'Die Mitarbeiterliste ist gerade nicht erreichbar.'
          : kind === 'window_failed'
            ? 'Die Termine und Arbeitszeiten sind gerade nicht erreichbar.'
            : undefined}
      </CalendarRetry>
    </CalendarNotice>
  );
}

'use client';

// The loading views import this file. Keep the filters' popover and fields in `calendar-filters.tsx`: with
// them here, the bundler regroups the app shell's shared chunks, one more script on every cold start.
import { PageTabs, type PageTabsProps } from '@/components/ui/page-tabs';
import type { CalendarView } from './calendar-container';

const CALENDAR_VIEWS: PageTabsProps<CalendarView>['items'] = [
  { value: 'day', label: 'Tag' },
  { value: 'week', label: 'Woche' },
  { value: 'month', label: 'Monat' },
];

export function CalendarViewTabs(
  props: { loading: true } | { value: CalendarView; onChange: (view: CalendarView) => void },
) {
  if ('loading' in props)
    return <PageTabs viewSwitch label="Kalenderansicht" items={CALENDAR_VIEWS} loading />;
  return (
    <PageTabs
      viewSwitch
      label="Kalenderansicht"
      items={CALENDAR_VIEWS}
      value={props.value}
      onChange={props.onChange}
    />
  );
}

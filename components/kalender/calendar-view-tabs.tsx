'use client';

// The loading views import this file. Keep the filters' popover and fields in `calendar-filters.tsx`: with
// them here, the bundler regroups the app shell's shared chunks, one more script on every cold start.
import { Users, ChevronDown } from 'lucide-react';
import { PageTabs, type PageTabsProps } from '@/components/ui/page-tabs';
import type { CalendarView } from './calendar-container';

export function MemberFilterLabel({ count }: { count: number | null }) {
  return (
    <>
      <Users aria-hidden />
      <span className="hidden font-normal text-muted-foreground sm:inline">Team:</span>
      <span>{count ?? 'Alle'}</span>
      <ChevronDown aria-hidden className="hidden @2xl:block" />
    </>
  );
}

const CALENDAR_VIEWS: PageTabsProps<CalendarView>['items'] = [
  { value: 'day', label: 'Tag' },
  { value: 'week', label: 'Woche' },
  { value: 'month', label: 'Monat' },
];

export function CalendarViewTabs(
  props: { loading: true } | { value: CalendarView; onChange: (view: CalendarView) => void },
) {
  return <PageTabs viewSwitch label="Kalenderansicht" items={CALENDAR_VIEWS} {...props} />;
}

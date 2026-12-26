'use client';

// The loading views import this file. Keep the filters' popover and fields in `calendar-filters.tsx`: with
// them here, the bundler regroups the app shell's shared chunks, one more script on every cold start.
import { Users, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageTabs, type PageTabsProps } from '@/components/ui/page-tabs';
import type { CalendarView } from './calendar-container';

/** Both ends of the team filter's selection; null means every member. */
export function MemberSelectionActions({ onChange }: { onChange: (members: string[] | null) => void }) {
  return (
    <div className="flex gap-2">
      <Button variant="outline" size="sm" className="flex-1 text-xs" onClick={() => onChange(null)}>
        Alle auswählen
      </Button>
      <Button variant="outline" size="sm" className="flex-1 text-xs" onClick={() => onChange([])}>
        Keine auswählen
      </Button>
    </div>
  );
}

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

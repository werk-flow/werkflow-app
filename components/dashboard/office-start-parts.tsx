// The office start's lazily loaded parts in one module, so they load as one chunk group: the
// pane layout's tabs come with the calendar's, and no group of their own re-packs the shared chunks.
import { CalendarContainer, type CalendarContainerProps } from '@/components/kalender/calendar-container';

export { OfficeStartLayout } from './office-start-layout';
export { WeeklyFigures } from './weekly-figures';

/** The calendar as its read hands it over. */
export function StartCalendar({ calendar }: { calendar: CalendarContainerProps }) {
  return (
    <CalendarContainer
      organizationId={calendar.organizationId}
      currentUserId={calendar.currentUserId}
      currentUserRole={calendar.currentUserRole}
      isAdminOrManager={calendar.isAdminOrManager}
      members={calendar.members}
      organizationSettings={calendar.organizationSettings}
      holidayCalendar={calendar.holidayCalendar}
      initialData={calendar.initialData}
      initialDate={calendar.initialDate}
      initialPreferences={calendar.initialPreferences}
      initialView={calendar.initialView}
    />
  );
}

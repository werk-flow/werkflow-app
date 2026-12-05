// The office start's lazily loaded parts in one module, so they load as one chunk group: the
// pane layout's tabs come with the calendar's, and no group of their own re-packs the shared chunks.
export { CalendarContainer } from '@/components/kalender/calendar-container';
export { OfficeStartLayout } from './office-start-layout';

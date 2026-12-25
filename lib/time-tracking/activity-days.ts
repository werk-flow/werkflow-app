import type { RecordedDay } from '@werkflow/domain/activity-days';
import type { TimeEntry } from './types';

// For the components only: it goes once the UI overhaul is on `main` (werk-flow/werkflow-planning#692).
export { activityDays } from '@werkflow/domain/activity-days';
export type ActivityDay = RecordedDay<TimeEntry>;

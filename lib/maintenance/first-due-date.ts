import { addLocalMonthsClamped } from '@werkflow/domain/berlin';

/** The create bound is shared by server validation and the pre-filled plan's field feedback. */
export function maintenanceFirstDueDateError(firstDueDate: string, today: string): string | null {
  return firstDueDate && firstDueDate < addLocalMonthsClamped(today, -60)
    ? 'Die erste Fälligkeit darf höchstens fünf Jahre zurückliegen. Wähle ein neueres Datum.'
    : null;
}

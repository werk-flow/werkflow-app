import { addLocalDays, formatBerlinLocalDate, formatBerlinLocalDateTime } from '@werkflow/domain/berlin';

/** „heute, 08:14“, „gestern, 17:02“, else the date: „12.12., 09:30“, with its year when earlier. */
export function recentTimeLabel(instant: string, now: Date): string {
  const today = formatBerlinLocalDate(now);
  const day = formatBerlinLocalDate(instant);
  const time = formatBerlinLocalDateTime(instant).slice(11, 16);
  // A clock a little ahead counts as today, never as a later day.
  if (day >= today) return `heute, ${time}`;
  if (day === addLocalDays(today, -1)) return `gestern, ${time}`;
  const [year, month, date] = day.split('-');
  return `${date}.${month}.${year === today.slice(0, 4) ? '' : year}, ${time}`;
}

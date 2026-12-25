'use client';

import { getWeeklyScheduleMinutes, WEEKDAY_SHORT_LABELS, type WorkSchedule } from '@/lib/personnel/schedule';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { VersionListItem, type VersionRowProps } from './version-list-item';

function formatScheduleDays(schedule: WorkSchedule): string {
  const parts: string[] = [];
  for (let i = 0; i < 7; i++) {
    const minutes = schedule.dayMinutes[i];
    if (minutes !== undefined && minutes > 0) {
      parts.push(`${WEEKDAY_SHORT_LABELS[i]} ${formatHoursShort(minutes)}`);
    }
  }
  return parts.length > 0 ? parts.join(' · ') : 'Keine Arbeitstage';
}

function formatHoursShort(minutes: number): string {
  const hours = minutes / 60;
  return `${hours.toLocaleString('de-DE', { maximumFractionDigits: 2 })} Std.`;
}

export function WorkScheduleListItem({ schedule, ...row }: VersionRowProps & { schedule: WorkSchedule }) {
  return (
    <VersionListItem
      {...row}
      version={schedule}
      subject="Wochenplan ab"
      title={`${formatDuration(getWeeklyScheduleMinutes(schedule))} pro Woche`}
      details={formatScheduleDays(schedule)}
    />
  );
}

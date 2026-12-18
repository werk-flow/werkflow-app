'use client';

import { memo } from 'react';
import { DAY_NAME_COLUMN_PX } from '@/lib/calendar/day-layout';

import { DAY_AXIS_CLASS, DAY_CORNER_CLASS, DAY_HEADER_CLASS } from './day-parts';

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** The hour axis of the day view; sub-labels appear as the zoom makes room. */
export const TimelineHeader = memo(function TimelineHeader({
  hourWidth,
  label,
}: {
  hourWidth: number;
  label: string | null;
}) {
  const showHalves = hourWidth >= 120;
  const showQuarters = hourWidth >= 220;
  return (
    <div role="row" className={DAY_HEADER_CLASS}>
      <div
        role="columnheader"
        className={DAY_CORNER_CLASS}
        style={{ width: DAY_NAME_COLUMN_PX }}
        title={label ?? undefined}
      >
        {label ?? 'Mitarbeiter'}
      </div>
      <div
        role="columnheader"
        aria-label="Uhrzeit"
        className={DAY_AXIS_CLASS}
        style={{ width: 24 * hourWidth }}
      >
        {HOURS.map((hour) => (
          <div
            key={hour}
            className="absolute top-0 h-full border-l border-calendar-grid"
            style={{ left: hour * hourWidth }}
          >
            <span className="absolute top-1.5 left-1 whitespace-nowrap text-xs font-medium tabular-nums text-muted-foreground">
              {String(hour).padStart(2, '0')}:00
            </span>
            {showHalves && (
              <span
                className="absolute top-2.5 whitespace-nowrap text-xs tabular-nums text-muted-foreground"
                style={{ left: hourWidth / 2 + 2 }}
              >
                :30
              </span>
            )}
            {showQuarters && (
              <>
                <span
                  className="absolute top-2.5 whitespace-nowrap text-xs tabular-nums text-muted-foreground"
                  style={{ left: hourWidth / 4 + 2 }}
                >
                  :15
                </span>
                <span
                  className="absolute top-2.5 whitespace-nowrap text-xs tabular-nums text-muted-foreground"
                  style={{ left: (hourWidth * 3) / 4 + 2 }}
                >
                  :45
                </span>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
});

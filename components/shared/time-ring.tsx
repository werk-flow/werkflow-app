'use client';

import { Fragment, useMemo, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { computeRingSegments, computeRingSegmentsFromTimeline } from '@/lib/time-tracking/helpers';
import type { ClockTimelineSegment } from '@/lib/time-tracking/types';

interface TimeRingProps {
  totalMinutes: number;
  breakMinutes?: number | undefined;
  timelineSegments?: ClockTimelineSegment[] | undefined;
  /** Resolved daily target (P1-04); the overtime ring starts beyond it. */
  targetMinutes?: number | undefined;
  children?: ReactNode;
}

const SEGMENT_COLORS: Record<string, string> = {
  work: 'var(--status-work)',
  break: 'var(--status-break)',
};
const OVERTIME_COLOR = 'var(--status-overtime)';
/** The page shows this far around an arc: work and break are equally light, so they never touch. */
const ARC_GAP = 2;

/** Wide enough for hours, minutes and seconds at the running step, and for a 320 px screen. */
const SIZE = 288;
const STROKE = 14;
const CENTER = SIZE / 2;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

// The overtime ring runs outside the main one, with a gap; the view box fits both.
const OVERTIME_STROKE = 6;
const OVERTIME_RADIUS = RADIUS + 10 + OVERTIME_STROKE / 2;
const OVERTIME_CIRCUMFERENCE = 2 * Math.PI * OVERTIME_RADIUS;
const OUTER_RADIUS = OVERTIME_RADIUS + OVERTIME_STROKE / 2;
const VIEW_BOX = `${CENTER - OUTER_RADIUS} ${CENTER - OUTER_RADIUS} ${2 * OUTER_RADIUS} ${2 * OUTER_RADIUS}`;

const MAIN_RING = { cx: CENTER, cy: CENTER, r: RADIUS, fill: 'none', strokeWidth: STROKE } as const;
const OVERTIME_RING = {
  cx: CENTER,
  cy: CENTER,
  r: OVERTIME_RADIUS,
  fill: 'none',
  strokeWidth: OVERTIME_STROKE,
} as const;

function RingSegmentArcs({ segments }: { segments: ReturnType<typeof computeRingSegments>['segments'] }) {
  return [...segments].reverse().map((seg, i) => {
    const arcLength = (seg.endFraction - seg.startFraction) * CIRCUMFERENCE;
    const offset = seg.startFraction * CIRCUMFERENCE;
    const gapLength = Math.min(arcLength + 2 * ARC_GAP, CIRCUMFERENCE);
    return (
      <Fragment key={i}>
        <circle
          {...MAIN_RING}
          strokeLinecap="round"
          stroke="var(--background)"
          strokeDasharray={`${gapLength} ${CIRCUMFERENCE - gapLength}`}
          strokeDashoffset={ARC_GAP - offset}
        />
        <circle
          {...MAIN_RING}
          strokeLinecap="round"
          stroke={SEGMENT_COLORS[seg.type]}
          strokeDasharray={`${arcLength} ${CIRCUMFERENCE - arcLength}`}
          strokeDashoffset={-offset}
        />
      </Fragment>
    );
  });
}

/** The day as a ring against its target; time past the target runs on a second ring outside it. */
export function TimeRing({
  totalMinutes,
  breakMinutes,
  timelineSegments,
  targetMinutes,
  children,
}: TimeRingProps) {
  const { segments, overtimeFraction } = useMemo(
    () =>
      timelineSegments && timelineSegments.length > 0
        ? computeRingSegmentsFromTimeline(timelineSegments, targetMinutes)
        : computeRingSegments(totalMinutes, breakMinutes, targetMinutes),
    [breakMinutes, targetMinutes, timelineSegments, totalMinutes],
  );
  const overtimeLength = overtimeFraction * OVERTIME_CIRCUMFERENCE;

  return (
    <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
      {/* The arcs follow the running clock every second, so they carry no transition: one would
          repaint half of every second (tests/audit/support/frames-at-rest.ts). */}
      <svg width={SIZE} height={SIZE} viewBox={VIEW_BOX} className="absolute inset-0 -rotate-90">
        {overtimeFraction > 0 && <circle {...OVERTIME_RING} className="stroke-muted/40" />}
        <circle {...MAIN_RING} className="stroke-muted" />
        {/* Reversed, so work paints on top of breaks. */}
        <RingSegmentArcs segments={segments} />
        {overtimeFraction > 0 && (
          <circle
            {...OVERTIME_RING}
            strokeLinecap="round"
            stroke={OVERTIME_COLOR}
            strokeDasharray={`${overtimeLength} ${OVERTIME_CIRCUMFERENCE - overtimeLength}`}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}

const FACT_DOTS = { work: 'bg-success-mid', break: 'bg-warning-mid', overtime: 'bg-info-mid' } as const;

type TimeFact = {
  /** The part of the ring the dot stands for. */
  part: keyof typeof FACT_DOTS;
  label: string;
  value: string;
  testId?: string;
  /** What the value is made of, on lines of its own under it. */
  detail?: ReactNode;
};

/** The ring's parts in words: one line each, the value at the right. */
export function TimeFacts({ facts }: { facts: readonly TimeFact[] }) {
  return (
    <dl className="space-y-2 text-sm">
      {facts.map(({ part, label, value, testId, detail }) => (
        <div key={part} data-testid={testId} className="flex flex-wrap items-center justify-between gap-x-3">
          <dt className="flex items-center gap-2 text-muted-foreground">
            <span className={cn('size-2 rounded-full', FACT_DOTS[part])} />
            {label}
          </dt>
          <dd className="whitespace-nowrap tabular-nums">{value}</dd>
          {detail ? <dd className="basis-full pl-4 text-xs text-muted-foreground">{detail}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

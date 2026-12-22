'use client';

import * as React from 'react';
import * as ProgressPrimitive from '@radix-ui/react-progress';

import { cn } from '@/lib/utils';

/** The full tones: a middle tone holds only 2.7 : 1 on the track. */
const TONES = { info: 'bg-info', progress: 'bg-primary-text', success: 'bg-success' } as const;

interface ProgressProps extends Omit<React.ComponentProps<typeof ProgressPrimitive.Root>, 'aria-label'> {
  /**
   * What the bar measures, in German („Tagesfortschritt: 80 %“): a progress
   * bar without a name tells a screen reader a number without its meaning
   * (axe `aria-progressbar-name`), so the name is required.
   */
  label: string;
  /** `success` once the goal is reached, or for the time worked toward it. */
  tone?: keyof typeof TONES;
}

function Progress({ className, tone = 'progress', value, label, ...props }: ProgressProps) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      aria-label={label}
      value={value}
      className={cn('bg-muted relative h-2 w-full overflow-hidden rounded-full', className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn('h-full w-full flex-1 transition-all', TONES[tone])}
        style={{ transform: `translateX(-${100 - (value || 0)}%)` }}
      />
    </ProgressPrimitive.Root>
  );
}

export { Progress };

export function ListProgress({ done, total, label }: { done: number; total: number; label: string }) {
  if (total <= 0) return <span className="text-muted-foreground">–</span>;
  return (
    <div className="inline-flex items-center gap-2 text-xs tabular-nums">
      <Progress className="h-1 w-14" tone="info" value={(100 * done) / total} label={label} />
      {done}/{total}
    </div>
  );
}

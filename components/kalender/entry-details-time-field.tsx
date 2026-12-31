'use client';

import { useState } from 'react';
import {
  addLocalDays,
  formatBerlinLocalDateTime,
  resolveCorrectedWallTime,
  resolveWallTimeAtOffsetOf,
} from '@werkflow/domain/berlin';
import { entryBusinessDate } from '@werkflow/domain/time-entries';
import type { TimeEntryType } from '@/lib/time-tracking/types';
import { closesDayBefore } from '@/lib/time-tracking/work-sessions';
import { StatusPill } from '@/components/ui/badge';
import { Field } from '@/components/ui/field';
import { TimeInput } from '@/components/ui/time-input';
import type { EntryStatus } from './entry-details-labels';

type EntryDetailsTimeFieldProps = {
  value: Date;
  entryType: TimeEntryType;
  /** The recorded instant: it decides which of the two repeated autumn hours a changed time means. */
  recordedAt: string;
  onChange: (date: Date) => void;
  label: string;
  status: EntryStatus;
};

/**
 * One recorded time of the block, shown and set in Berlin time on every device. Its day is the
 * block's own date field.
 */
export function EntryDetailsTimeField({
  value,
  entryType,
  recordedAt,
  onChange,
  label,
  status,
}: EntryDetailsTimeFieldProps) {
  // Shown until the field loses focus: on 29 March the 2 of 21:30 already stores 03:30, and showing
  // that would make the next digit start a new hour.
  const [typedTime, setTypedTime] = useState<string | null>(null);

  const handleTimeChange = (newTime: string) => {
    setTypedTime(newTime);
    if (newTime === formatBerlinLocalDateTime(value).slice(11)) return;
    const day = entryBusinessDate({ entryType, timestamp: value.toISOString() });
    let changed = resolveCorrectedWallTime(`${day}T${newTime}`, recordedAt);
    if (changed && closesDayBefore({ entryType, timestamp: changed.toISOString() }))
      changed = resolveWallTimeAtOffsetOf(`${addLocalDays(day, 1)}T${newTime}`, recordedAt);
    if (changed) onChange(changed);
  };

  return (
    <Field density="form" label={label} className="grid-cols-[minmax(0,1fr)_auto] items-center">
      <StatusPill domain="timeEntry" state={status.state} size="sm">
        {status.label}
      </StatusPill>
      <TimeInput
        value={typedTime ?? formatBerlinLocalDateTime(value).slice(11)}
        onChange={handleTimeChange}
        onBlur={() => setTypedTime(null)}
        className="col-span-2"
      />
    </Field>
  );
}

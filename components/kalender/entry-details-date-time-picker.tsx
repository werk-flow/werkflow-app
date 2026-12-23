'use client';

import { useState } from 'react';
import { Clock } from 'lucide-react';
import {
  formatBerlinLocalDate,
  formatBerlinLocalDateTime,
  resolveCorrectedWallTime,
} from '@werkflow/domain/berlin';

import { Field } from '@/components/ui/field';
import { TimeInput } from '@/components/ui/time-input';

type EntryDetailsDateTimePickerProps = {
  value: Date;
  /** The recorded instant: it decides which of the two repeated autumn hours a changed time means. */
  recordedAt: string;
  onChange: (date: Date) => void;
  label: string;
  /** The block's day; the block has one date field for all its times. */
  dateLabel: string | undefined;
};

/** One recorded time of the block, shown and set in Berlin time on every device. */
export function EntryDetailsDateTimePicker({
  value,
  recordedAt,
  onChange,
  label,
  dateLabel,
}: EntryDetailsDateTimePickerProps) {
  // Shown until the field loses focus: on 29 March the 2 of 21:30 already stores 03:30, and showing
  // that would make the next digit start a new hour.
  const [typedTime, setTypedTime] = useState<string | null>(null);

  const handleTimeChange = (newTime: string) => {
    setTypedTime(newTime);
    const changed = resolveCorrectedWallTime(`${formatBerlinLocalDate(value)}T${newTime}`, recordedAt);
    if (changed) onChange(changed);
  };

  return (
    <Field label={label}>
      <div className="flex gap-2">
        <div className="flex-1">
          <div className="flex h-10 items-center rounded-md border border-input bg-muted px-3 text-sm text-muted-foreground">
            {dateLabel}
          </div>
        </div>
        <div className="relative w-28">
          <Clock className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <TimeInput
            value={typedTime ?? formatBerlinLocalDateTime(value).slice(11)}
            onChange={handleTimeChange}
            onBlur={() => setTypedTime(null)}
            className="pl-10 pr-2"
          />
        </div>
      </div>
    </Field>
  );
}

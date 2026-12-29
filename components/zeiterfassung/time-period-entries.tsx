'use client';
import { EntryList } from './time-period-rows';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatBerlin } from '@/lib/utils';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { activityLabel, type RecordedTimeExplanation } from '@/lib/time-accounts/period-finding-groups';
/** The day, time, activity and minutes of each entry the finding is about. */
export function RecordedTimeEntries({ recorded }: { recorded: RecordedTimeExplanation }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <EntryList
      summary={
        <p className="text-muted-foreground">
          {recorded.entries.length === 1 ? '1 Zeit' : `${recorded.entries.length} Zeiten`} ·{' '}
          <span className="whitespace-nowrap">{formatDuration(recorded.minutes)}</span>
        </p>
      }
      toggle={
        recorded.entries.length > 3 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Weniger anzeigen' : 'Alle anzeigen'}
          </Button>
        )
      }
    >
      {(expanded ? recorded.entries : recorded.entries.slice(0, 3)).map((entry) => (
        <li key={`${entry.startedAt}:${entry.endedAt}:${entry.activityKind}`}>
          {formatBerlin(entry.date, 'weekdayDate')} · {formatBerlin(entry.startedAt, 'time')}–
          {formatBerlin(entry.endedAt, 'time')} · {activityLabel(entry.activityKind)} ·{' '}
          <span className="whitespace-nowrap">{formatDuration(entry.minutes)}</span>
        </li>
      ))}
    </EntryList>
  );
}

import { StatusPill } from '@/components/ui/badge';

const VALIDITY_LABELS = { current: 'Aktuell', scheduled: 'Geplant', past: 'Früher' } as const;

/** Whether a dated version of someone's employment terms or work schedule applies. */
export function ValidityPill({ isCurrent, isScheduled }: { isCurrent: boolean; isScheduled: boolean }) {
  const state = isCurrent ? 'current' : isScheduled ? 'scheduled' : 'past';
  return (
    <StatusPill domain="validity" state={state} size="sm">
      {VALIDITY_LABELS[state]}
    </StatusPill>
  );
}

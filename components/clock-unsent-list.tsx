'use client';

import { STOPPED_REASONS, type StoppedStatus } from '@werkflow/copy/field-sync';

import { StatusPill } from '@/components/ui/badge';
import { Marker } from '@/components/ui/marker';
import type { ClockDeviceView, UnsentTimeEvent } from '@/lib/field-sync/device/time-outbox';
import { TIME_ACTIVITY_LABELS } from '@/lib/time-tracking/types';
import { formatBerlinDateTime } from '@/lib/utils';

const STOPPED_LABELS: Record<StoppedStatus, string> = {
  failed: 'Nicht übertragen',
  conflict: 'Konflikt',
  correction: 'Korrektur nötig',
  unreadable: 'Nicht lesbar',
};

/** The state of the first unsent event, which the whole chain shares. */
export function unsentChainStatus(view: ClockDeviceView): Exclude<UnsentTimeEvent['status'], 'held'> {
  const status = view.events[0]?.status;
  return status === undefined || status === 'held' ? 'pending' : status;
}

/** The sentence under the list: what happens next, or why the chain stopped and what the person can do. */
export function unsentChainReason(view: ClockDeviceView): string {
  const status = unsentChainStatus(view);
  if (status === 'pending')
    return 'Deine Zeiten sind auf diesem Gerät gespeichert und werden gesendet, sobald es Netz hat.';
  return STOPPED_REASONS[status](view.events.find((event) => event.code !== null)?.code ?? null);
}

/** The badge of an unsent chain: it waits for signal, was refused, or needs the person. */
export function UnsentStatusBadge({ view }: { view: ClockDeviceView }) {
  // Set-aside records alone wait for nothing: they stay until the person deletes them.
  if (view.events.length === 0)
    return (
      <span data-clock-unsent="set_aside" className="inline-flex">
        <StatusPill domain="clockEvent" state="set_aside">
          Beiseitegelegt
        </StatusPill>
      </span>
    );
  const status = unsentChainStatus(view);
  return (
    <span data-clock-unsent={status} className="inline-flex">
      {status === 'conflict' ? (
        <Marker name="conflict">{STOPPED_LABELS.conflict}</Marker>
      ) : (
        <StatusPill domain="clockEvent" state={status}>
          {status === 'pending' ? 'Wartet auf Netz' : STOPPED_LABELS[status]}
        </StatusPill>
      )}
    </span>
  );
}

function unsentEventLabel(event: UnsentTimeEvent): string {
  if (event.status === 'unreadable') return 'Nicht lesbare Stempelzeit';
  if (event.action === 'end' || !event.selection) return 'Erfassung beendet';
  return `${TIME_ACTIVITY_LABELS[event.selection.kind]} gestartet`;
}

/** Every unsent event with the time the person captured it, oldest first. */
export function UnsentEventList({ view }: { view: ClockDeviceView }) {
  return (
    <ul className="divide-y rounded-md border" aria-label="Nicht übertragene Zeiten">
      {view.events.map((event) => (
        <li key={event.operationId} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
          <span className="min-w-0 font-medium">{unsentEventLabel(event)}</span>
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {formatBerlinDateTime(event.capturedAt)}
          </span>
        </li>
      ))}
    </ul>
  );
}

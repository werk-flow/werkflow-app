'use client';

import { useState, type ReactElement } from 'react';
import { Section } from '@/components/shared/section';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { useServerAction } from '@/hooks/use-server-action';
import { getEquipmentPredecessorHistory } from '@/lib/installed-equipment/actions';
import type { EquipmentPredecessorEvent, EquipmentPredecessorHistory } from '@/lib/installed-equipment/types';
import { EquipmentHistoryTimeline } from './equipment-detail-sections';

const LOAD_FAILED = 'Ältere Einträge konnten nicht geladen werden. Versuche es erneut.';

/**
 * The history of the records this Anlage replaced, after its own history:
 * the first page comes with the detail, further pages load on request.
 */
export function EquipmentPredecessorHistorySection({
  equipmentId,
  initial,
}: {
  equipmentId: string;
  initial: EquipmentPredecessorHistory;
}): ReactElement | null {
  const [loaded, setLoaded] = useState<{
    firstPage: string;
    events: EquipmentPredecessorEvent[];
    nextOffset: number | null;
  }>();
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(getEquipmentPredecessorHistory);
  // Older pages count on the first page they were loaded under; a refreshed
  // first page that differs (a backdated event) starts the paging over.
  const firstPage = initial.events.map((event) => event.id).join(',');
  const older = loaded?.firstPage === firstPage ? loaded : undefined;
  // Hidden while empty: the replaced Anlage has no history to continue.
  if (initial.events.length === 0) return null;
  // An event recorded while paging shifts later offsets by one; each event shows once.
  const events = [
    ...new Map([...initial.events, ...(older?.events ?? [])].map((event) => [event.id, event])).values(),
  ];
  const nextOffset = older ? older.nextOffset : initial.nextOffset;

  async function loadOlder(offset: number): Promise<void> {
    setError(null);
    // A rejected request (a gateway error) fails like a refused one; the
    // offset stays, so the button retries the same page.
    const result = await run({ equipmentId, offset }).catch(() => null);
    if (!result?.success) {
      setError(LOAD_FAILED);
      return;
    }
    setLoaded({
      firstPage,
      events: [...(older?.events ?? []), ...result.history.events],
      nextOffset: result.history.nextOffset,
    });
  }

  return (
    <Section
      title="Historie beim Vorgänger"
      note="Was an der ersetzten Anlage passiert ist, neueste zuerst."
      state={{
        kind: 'ready',
        content: (
          <>
            <EquipmentHistoryTimeline
              events={events}
              origin={(event) => `beim Vorgänger ${event.equipmentNumber} · ${event.equipmentName}`}
            />
            {nextOffset !== null && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-4"
                pending={isPending}
                onClick={() => void loadOlder(nextOffset)}
              >
                Ältere Einträge laden
              </Button>
            )}
            <ErrorText>{error}</ErrorText>
          </>
        ),
      }}
    />
  );
}

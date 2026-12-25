import { useState } from 'react';
import { TimeBlock } from '@/components/kalender/day-view/time-block';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { calculateCalendarWorkBlocks, type CalendarWorkBlock } from '@/lib/time-tracking/calendar-blocks';
import type { TimeEntry } from '@/lib/time-tracking/types';

declare global {
  interface Window {
    /** Brings the change the dialog saved, as the calendar's refresh does after the dialog closed. */
    returnFocusRefresh?: () => void;
  }
}

/** The block of one closed hour; an entry pair a day keeps each block on its own. */
export function closedHour(id: string, date: string, hour: number): CalendarWorkBlock {
  const entries = [0, 1].map((offset): TimeEntry => {
    const timestamp = `${date}T${String(hour + offset).padStart(2, '0')}:00:00.000Z`;
    return {
      id: `${id}-${offset}`,
      userId: 'worker',
      organizationId: 'org',
      entryType: offset === 0 ? 'clock_in' : 'clock_out',
      timestamp,
      isManual: false,
      jobId: null,
      status: 'approved',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      activityKind: 'work',
    };
  });
  const [block] = calculateCalendarWorkBlocks(entries);
  if (!block) throw new Error('The entry pair makes no block.');
  return block;
}

const dayBlock = (id: string, hour: number) => ({
  block: closedHour(id, '2026-09-08', hour),
  startMinutes: hour * 60,
  day: 'Dienstag',
});

/** Called on render only: every contract loads this module, also one whose clock stands before these entries. */
const initialBlocks = () => [dayBlock('first', 6), dayBlock('second', 8), dayBlock('third', 10)];
type Change = { id: string; day: string | null };

/**
 * Real time blocks on two days with a text field after them, and a row that is
 * a table's on a wide screen and a stacked one on a phone.
 */
export function ReturnFocusFixture(): React.JSX.Element {
  const [blocks, setBlocks] = useState(initialBlocks);
  const [open, setOpen] = useState<string | null>(null);
  const [rowOpen, setRowOpen] = useState(false);
  const apply = ({ id, day }: Change): void =>
    setBlocks((current) =>
      current.flatMap((item) => (item.block.id !== id ? [item] : day === null ? [] : [{ ...item, day }])),
    );
  const save = (day: string | null, refresh: 'before' | 'after'): void => {
    if (!open) return;
    const change = { id: open, day };
    if (refresh === 'before') apply(change);
    else window.returnFocusRefresh = () => apply(change);
    setOpen(null);
  };
  return (
    <main className="space-y-4 p-6">
      <h1>Komponentenverträge</h1>
      <Button variant="outline">Davor</Button>
      <section aria-label="Liste">
        <div className="hidden md:block">
          <Button data-focus-key="row:visit" onClick={() => setRowOpen(true)}>
            Tabellenzeile öffnen
          </Button>
        </div>
        <div className="md:hidden">
          <Button data-focus-key="row:visit" onClick={() => setRowOpen(true)}>
            Listenzeile öffnen
          </Button>
        </div>
      </section>
      {['Dienstag', 'Mittwoch'].map((day) => (
        <section key={day} aria-label={day} className="relative" style={{ height: 64, width: 900 }}>
          {blocks
            .filter((item) => item.day === day)
            .map(({ block, startMinutes }) => (
              <TimeBlock
                key={block.id}
                block={block}
                segments={[{ id: block.id, type: 'work', startMinutes, endMinutes: startMinutes + 60 }]}
                startMinutes={startMinutes}
                endMinutes={startMinutes + 60}
                hourWidth={60}
                laneTop="3px"
                laneHeight="50px"
                changeRequestMap={{}}
                showName={null}
                canManage
                onOpen={() => setOpen(block.id)}
                onPointerDownMove={() => {}}
                onPointerDownEdge={() => {}}
              />
            ))}
        </section>
      ))}
      <Input aria-label="Notiz" />
      <Dialog open={open !== null} onOpenChange={(next) => !next && setOpen(null)}>
        <DialogContent>
          <DialogTitle>Eintrag</DialogTitle>
          <DialogDescription>Der Eintrag wird gelöscht oder verschoben.</DialogDescription>
          <DialogFooter>
            <Button onClick={() => save(null, 'after')}>Löschen</Button>
            <Button onClick={() => save(null, 'before')}>Sofort löschen</Button>
            <Button onClick={() => save('Mittwoch', 'after')}>Auf Mittwoch legen</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={rowOpen} onOpenChange={setRowOpen}>
        <DialogContent>
          <DialogTitle>Zeile</DialogTitle>
          <DialogDescription>Das Fenster wird inzwischen schmaler.</DialogDescription>
        </DialogContent>
      </Dialog>
    </main>
  );
}

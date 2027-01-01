import { useEffect, useState } from 'react';
import { TimeBlock } from '@/components/kalender/day-view/time-block';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { calculateCalendarWorkBlocks, type CalendarWorkBlock } from '@/lib/time-tracking/calendar-blocks';
import type { TimeEntry } from '@/lib/time-tracking/types';

declare global {
  interface Window {
    /** Brings the change the dialog saved, as the calendar's refresh does after the dialog closed. */
    returnFocusRefresh?: () => void;
    /** Renders the record as its next read does. */
    returnFocusRead?: (read: 'failed' | 'good') => void;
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
const SUPPLIERS = ['Kupfer GmbH', 'Rohr AG'];
const PARTS = ['Pumpe', 'Ventil'];

/** A record whose header leaves the retry to the region below it, and two regions with a retry each. */
function StaleRecord({ onOpen }: { onOpen: () => void }): React.JSX.Element {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    window.returnFocusRead = (read) => setStale(read === 'failed');
  }, []);
  const read = { stale, onRetry: async () => setStale(false) };
  return (
    <section aria-label="Akte">
      <StaleRegion {...read} notice={null}>
        <Button onClick={onOpen}>Im Kopf öffnen</Button>
      </StaleRegion>
      <section aria-label="Arbeitsschritte">
        <StaleRegion {...read}>Noch kein Schritt</StaleRegion>
      </section>
      <section aria-label="Nachweis">
        <StaleRegion {...read}>
          <Button onClick={onOpen}>Im Nachweis öffnen</Button>
        </StaleRegion>
      </section>
    </section>
  );
}

type Change = { id: string; day: string | null };

/**
 * Real time blocks on two days with a text field after them, and a row that is
 * a table's on a wide screen and a stacked one on a phone. Before the blocks,
 * entries in a tab, a picker whose popup opens a dialog, and entries in an
 * expanded section with a field that is locked while the entry's dialog is open.
 */
export function ReturnFocusFixture(): React.JSX.Element {
  const [blocks, setBlocks] = useState(initialBlocks);
  const [open, setOpen] = useState<string | null>(null);
  const [plainDialog, setPlainDialog] = useState<'Zeile' | 'Person anlegen' | null>(null);
  const [deleted, setDeleted] = useState<readonly string[]>([]);
  const apply = ({ id, day }: Change): void => {
    if (day === null) setDeleted((current) => [...current, id]);
    setBlocks((current) =>
      current.flatMap((item) => (item.block.id !== id ? [item] : day === null ? [] : [{ ...item, day }])),
    );
  };
  const save = (day: string | null, refresh: 'before' | 'after'): void => {
    if (!open) return;
    const change = { id: open, day };
    if (refresh === 'before') apply(change);
    else window.returnFocusRefresh = () => apply(change);
    setOpen(null);
  };
  const entries = (names: string[]): React.JSX.Element => (
    <div className="flex gap-2">
      {names
        .filter((name) => !deleted.includes(name))
        .map((name) => (
          <Button key={name} variant="outline" onClick={() => setOpen(name)}>
            {name}
          </Button>
        ))}
    </div>
  );
  return (
    <main className="space-y-4 p-6">
      {/* Opens a dialog and takes no focus itself, as a drag over a calendar day does. */}
      <h1 onDoubleClick={() => setPlainDialog('Zeile')}>Komponentenverträge</h1>
      <Button variant="outline">Davor</Button>
      <section aria-label="Liste">
        <div className="hidden md:block">
          <Button data-focus-key="row:visit" onClick={() => setPlainDialog('Zeile')}>
            Tabellenzeile öffnen
          </Button>
        </div>
        <div className="md:hidden">
          <Button data-focus-key="row:visit" onClick={() => setPlainDialog('Zeile')}>
            Listenzeile öffnen
          </Button>
        </div>
      </section>
      <Tabs defaultValue="suppliers">
        <TabsList aria-label="Artikel">
          <TabsTrigger value="suppliers">Lieferanten</TabsTrigger>
        </TabsList>
        <TabsContent value="suppliers">{entries(SUPPLIERS)}</TabsContent>
      </Tabs>
      <StaleRecord onOpen={() => setPlainDialog('Zeile')} />
      <SearchableSelect
        value=""
        onChange={() => {}}
        options={[{ value: 'anna', label: 'Anna Beispiel' }]}
        placeholder="Person wählen"
        ariaLabel="Person"
        searchPlaceholder="Person suchen"
        emptyMessage="Keine Person gefunden"
        action={{ label: 'Person anlegen', icon: null, onClick: () => setPlainDialog('Person anlegen') }}
      />
      <FormDisclosure defaultOpen>
        {entries(PARTS)}
        <Input aria-label="Bemerkung" readOnly={open !== null} />
      </FormDisclosure>
      {['Dienstag', 'Mittwoch'].map((day) => (
        <section key={day} aria-label={day} className="relative" style={{ height: 64, width: 900 }}>
          {blocks
            .filter((item) => item.day === day)
            .map(({ block, startMinutes }) => (
              <TimeBlock
                key={block.id}
                block={block}
                segments={[
                  {
                    id: block.id,
                    type: 'work',
                    startMinutes,
                    endMinutes: startMinutes + 60,
                    elapsedMs: 60 * 60_000,
                  },
                ]}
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
      <Dialog open={plainDialog !== null} onOpenChange={(next) => !next && setPlainDialog(null)}>
        <DialogContent>
          <DialogTitle>{plainDialog}</DialogTitle>
          <DialogDescription>Der Dialog ändert nichts.</DialogDescription>
        </DialogContent>
      </Dialog>
    </main>
  );
}

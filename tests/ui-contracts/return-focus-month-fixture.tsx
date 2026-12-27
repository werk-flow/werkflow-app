import { useState } from 'react';
import type { CalendarSurfaceActions } from '@/components/kalender/board/types';
import { JobEventPopover, type OpenCard } from '@/components/kalender/job-event-popover';
import { MonthCellEntry } from '@/components/kalender/month-view/month-cell-entry';
import { MonthDayCell } from '@/components/kalender/month-view/month-day-cell';
import { CalendarClockContext } from '@/components/kalender/surface/use-now-tick';
import { CalendarMonthWeek } from '@/components/shared/calendar-month';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import type { MonthCellItem } from '@/lib/calendar/month-cell-items';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import { contractJob } from './calendar-service-boundaries';
import { closedHour } from './return-focus-fixture';

type DayItem = { date: string; item: MonthCellItem };

const DAYS = ['2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11'];
/** Before every day shown, so the visit has not started and can be cancelled. */
const NOW = Date.parse('2026-09-07T08:00:00.000Z');
const settings = getDefaultTimeTrackingSettings('org');

function blockItem(name: string, date: string, hour: number): DayItem {
  const block = closedHour(name, date, hour);
  const startMinutes = hour * 60;
  const endMinutes = startMinutes + 60;
  return {
    date,
    item: {
      kind: 'block',
      key: name,
      block,
      userId: 'worker',
      name,
      startMinutes,
      endMinutes,
      dateIso: date,
    },
  };
}

function visitItem(title: string, date: string): DayItem {
  const job = { ...contractJob(title), plannedDate: date, occurrenceId: 'visit' };
  return { date, item: { kind: 'job', key: title, job } };
}

/** Called on render only, like the blocks of `ReturnFocusFixture`. */
const initialItems = (): DayItem[] => [
  ...['Anna', 'Bernd', 'Clara', 'Dora'].map((name, index) => blockItem(name, '2026-09-08', 6 + index * 2)),
  blockItem('Emil', '2026-09-09', 6),
  visitItem('Wartung', '2026-09-10'),
  blockItem('Frida', '2026-09-11', 6),
];

/**
 * Real month cells: a day with „+1 mehr", a day with one block, and a day
 * whose only entry is a visit with the real card popover and its edit dialog.
 */
export function ReturnFocusMonthFixture(): React.JSX.Element {
  const [items, setItems] = useState(initialItems);
  const [open, setOpen] = useState<string | null>(null);
  const [card, setCard] = useState<OpenCard | null>(null);
  const [more, setMore] = useState<string | null>(null);
  const removeOnRefresh = (key: string): void => {
    window.returnFocusRefresh = () => setItems((current) => current.filter(({ item }) => item.key !== key));
  };
  const actions: CalendarSurfaceActions = {
    isManager: true,
    onOpenCard: (job, anchor, row) => {
      removeOnRefresh(job.title);
      setCard({ job, anchor, row });
    },
    onAddEntry: () => {},
    onPark: () => {},
    closedPeriods: [],
    approvalHolder: null,
  };
  const itemFor = (item: MonthCellItem, full: boolean, lane?: number): React.JSX.Element => (
    <MonthCellEntry
      key={item.key}
      item={item}
      full={full}
      lane={lane}
      draggable={false}
      canManage
      isAdminOrManager
      nowTick={NOW}
      organizationSettings={settings}
      actions={actions}
      startDrag={() => {}}
      onSessionClick={() => setOpen(item.key)}
    />
  );
  return (
    <CalendarClockContext.Provider value={NOW}>
      <BannerProvider>
        <main className="space-y-4 p-6">
          <h1>Komponentenverträge</h1>
          <div role="grid" aria-label="Monat">
            <CalendarMonthWeek desktop>
              {DAYS.map((date, index) => (
                <MonthDayCell
                  key={date}
                  cell={{
                    date,
                    weekday: index + 2,
                    inMonth: true,
                    isToday: false,
                    isWeekend: false,
                    isPast: false,
                    tabStop: index === 0,
                  }}
                  index={index}
                  desktop
                  touch={false}
                  bars={[]}
                  barFor={() => <></>}
                  label={undefined}
                  items={items.filter((entry) => entry.date === date).map(({ item }) => item)}
                  itemFor={itemFor}
                  openMore={more}
                  onOpenMore={setMore}
                  onOpenDay={() => {}}
                  canAdd
                  onAdd={() => {}}
                />
              ))}
            </CalendarMonthWeek>
          </div>
          <JobEventPopover
            card={card}
            onClose={() => setCard(null)}
            memberNames={{}}
            canEditPlanning
            rows={[]}
            mutations={null}
            onPark={null}
          />
          <Dialog open={open !== null} onOpenChange={(next) => !next && setOpen(null)}>
            <DialogContent>
              <DialogTitle>Eintrag</DialogTitle>
              <DialogDescription>Der Eintrag wird gelöscht.</DialogDescription>
              <DialogFooter>
                <Button
                  onClick={() => {
                    if (open) removeOnRefresh(open);
                    setOpen(null);
                  }}
                >
                  Löschen
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </main>
      </BannerProvider>
    </CalendarClockContext.Provider>
  );
}

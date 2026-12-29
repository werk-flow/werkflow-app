import { afterAll, beforeAll, expect, setSystemTime, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { TimeBlock } from '@/components/kalender/day-view/time-block';
import { deriveDayRows } from '@/lib/calendar/day-rows';
import { recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { TimeEntry } from '@/lib/time-tracking/types';

const hostZone = process.env.TZ;
const now = new Date('2026-10-25T12:00:00Z');
beforeAll(() => {
  process.env.TZ = 'Europe/Berlin';
  setSystemTime(now);
});
afterAll(() => {
  setSystemTime();
  if (hostZone === undefined) delete process.env.TZ;
  else process.env.TZ = hostZone;
});

function renderAutumnBlock(entries: TimeEntry[]) {
  const hourWidth = 200;
  const [row] = deriveDayRows({
    boardRows: [],
    days: new Map(),
    members: [{ userId: 'person', name: 'Jana Beispiel', role: 'employee' }],
    jobs: [],
    entries,
    dateIso: '2026-10-25',
    dayStart: new Date(2026, 9, 25),
    now,
    organizationSettings: { ...getDefaultTimeTrackingSettings('org'), breakMode: 'manual' },
    hourWidth,
    isManager: false,
    people: new Map(),
  });
  const [item] = row?.items ?? [];
  if (item?.kind !== 'block') throw new Error('Expected a recorded block on the Berlin day.');
  return renderToStaticMarkup(
    <TimeBlock
      block={item.block}
      segments={item.segments}
      startMinutes={item.startMinutes}
      endMinutes={item.endMinutes}
      hourWidth={hourWidth}
      laneTop="0"
      laneHeight="40px"
      changeRequestMap={{}}
      showName={null}
      canManage={false}
      onOpen={() => {}}
      onPointerDownMove={() => {}}
      onPointerDownEdge={() => {}}
    />,
  );
}

test('the compact block from the first 02:45 to the second 02:15 announces its end and 30 elapsed minutes', () => {
  const markup = renderAutumnBlock([
    recordedEntry('in', 'clock_in', Date.parse('2026-10-25T02:45:00+02:00')),
    recordedEntry('out', 'clock_out', Date.parse('2026-10-25T02:15:00+01:00')),
  ]);
  const label = 'Arbeitszeit 02:45 bis 02:15, Arbeit, 30 Min.';
  expect(markup).toContain(`aria-label="${label}"`);
  expect(markup).toContain(`title="${label}"`);
  expect(markup).toContain('>30 Min.<');
});

test('the wide block shows and announces the second 02:15 even when a break began at the first 02:50', () => {
  const markup = renderAutumnBlock([
    recordedEntry('in', 'clock_in', Date.parse('2026-10-25T01:00:00+02:00')),
    recordedEntry('pause', 'break_start', Date.parse('2026-10-25T02:50:00+02:00')),
    recordedEntry('resume', 'break_end', Date.parse('2026-10-25T02:05:00+01:00')),
    recordedEntry('out', 'clock_out', Date.parse('2026-10-25T02:15:00+01:00')),
  ]);
  expect(markup).toContain('>01:00–02:15<');
  expect(markup).toContain('aria-label="Arbeitszeit 01:00 bis 02:15, Arbeit, 2 Std., Pause 15 Min."');
});

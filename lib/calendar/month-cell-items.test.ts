import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { isMultiDay, monthCellItemsByDate } from './month-cell-items';
import type { CalendarJob } from '@/lib/jobs/types';
import { calculateCalendarWorkBlocks, type CalendarWorkBlock } from '@/lib/time-tracking/calendar-blocks';
import type { TimeEntry } from '@/lib/time-tracking/types';

const job = (overrides: Partial<CalendarJob>): CalendarJob => ({
  id: 'o',
  occurrenceId: 'o',
  title: 'Wartung Heizung',
  jobNumber: 'AUF-1',
  status: 'nicht_bearbeitet',
  executionState: null,
  priority: 'mittel',
  plannedDate: '2026-10-05',
  plannedTime: '09:00',
  estimatedDurationMinutes: 60,
  plannedWorkingMinutes: null,
  location: 'Berlin',
  clientName: 'Müller GmbH',
  clientAddress: null,
  projectName: null,
  projectNumber: null,
  assignedUserIds: ['u1'],
  assignedEmployeeRecordIds: ['r1'],
  ...overrides,
});

const entry: TimeEntry = {
  id: 'e',
  userId: 'u1',
  organizationId: 'org',
  entryType: 'clock_in',
  timestamp: '2026-10-05T07:30:00+02:00',
  isManual: false,
  jobId: null,
  status: 'approved',
  reviewedBy: null,
  reviewedAt: null,
  createdAt: '2026-10-05T07:30:00+02:00',
  updatedAt: '2026-10-05T07:30:00+02:00',
};

const block = (overrides: Partial<CalendarWorkBlock>): CalendarWorkBlock => ({
  id: 'b',
  userId: 'u1',
  organizationId: 'org',
  jobId: null,
  start: '2026-10-05T07:30:00+02:00',
  end: '2026-10-05T10:00:00+02:00',
  startEntry: entry,
  endEntry: null,
  segments: [],
  sourceEntries: [entry],
  isOpen: false,
  isOnBreak: false,
  isComposite: false,
  isPending: false,
  ...overrides,
});

const range = { from: '2026-09-28', to: '2026-11-08' };

describe('month multi-day visits', () => {
  test('a visit longer than one day is multi-day, a one-day or open-ended visit is not', () => {
    expect(isMultiDay(job({ plannedDate: '2026-10-05', endDateExclusive: '2026-10-07' }))).toBe(true);
    expect(isMultiDay(job({ plannedDate: '2026-10-05', endDateExclusive: '2026-10-06' }))).toBe(false);
    expect(isMultiDay(job({ plannedDate: '2026-10-05', endDateExclusive: null }))).toBe(false);
  });
});

describe('month cell items', () => {
  test('lists single-day visits in range and leaves multi-day visits to the bars', () => {
    const { itemsByDate } = monthCellItemsByDate({
      jobs: [
        job({ id: 'single' }),
        job({ id: 'multi', endDateExclusive: '2026-10-08' }),
        job({ id: 'outside', plannedDate: '2026-12-01' }),
        job({ id: 'unplanned', plannedDate: null }),
      ],
      blocksByUser: new Map(),
      nameByUser: new Map(),
      nowTick: 0,
      range,
    });
    expect([...itemsByDate].map(([date, items]) => [date, items.map((item) => item.key)])).toEqual([
      ['2026-10-05', ['single']],
    ]);
  });

  test('adds work blocks with minutes and the member name, sorted with visits by start time', () => {
    const { itemsByDate, blocksByUserDate } = monthCellItemsByDate({
      jobs: [
        job({ id: 'visit', plannedTime: '07:31' }),
        job({ id: 'untimed', plannedTime: null }),
        job({ id: 'same', plannedTime: '07:30' }),
      ],
      blocksByUser: new Map([
        [
          'u1',
          [block({ id: 'early', start: '2026-10-05T07:30:45+02:00', end: '2026-10-05T10:00:15+02:00' })],
        ],
      ]),
      nameByUser: new Map([['u1', 'Anna Berg']]),
      nowTick: 0,
      range,
    });
    const items = itemsByDate.get('2026-10-05') ?? [];
    expect(items.map((item) => item.key)).toEqual(['untimed', 'same', 'early', 'visit']);
    const recorded = items[2];
    expect(
      recorded?.kind === 'block' ? [recorded.name, recorded.startMinutes, recorded.endMinutes] : null,
    ).toEqual(['Anna Berg', 450.75, 600.25]);
    expect(blocksByUserDate.get('u1:2026-10-05')).toEqual([
      {
        id: 'early',
        startMs: new Date('2026-10-05T07:30:45+02:00').getTime(),
        endMs: new Date('2026-10-05T10:00:15+02:00').getTime(),
      },
    ]);
  });

  test('a block beside the range is no item, and the drop checks still know it', () => {
    const { itemsByDate, blocksByUserDate } = monthCellItemsByDate({
      jobs: [],
      blocksByUser: new Map([['u1', [block({ id: 'beside' })]]]),
      nameByUser: new Map(),
      nowTick: 0,
      range: { from: '2026-10-06', to: '2026-11-08' },
    });
    expect(itemsByDate.size).toBe(0);
    expect(blocksByUserDate.get('u1:2026-10-05')?.map(({ id }) => id)).toEqual(['beside']);
  });

  test('ends an open block at the tick and names an unknown member generically', () => {
    const nowTick = new Date('2026-10-05T08:30:00+02:00').getTime();
    const { itemsByDate } = monthCellItemsByDate({
      jobs: [],
      blocksByUser: new Map([['u2', [block({ id: 'open', userId: 'u2', end: null, isOpen: true })]]]),
      nameByUser: new Map(),
      nowTick,
      range,
    });
    const item = itemsByDate.get('2026-10-05')?.[0];
    expect(item?.kind === 'block' ? [item.name, item.endMinutes] : null).toEqual(['Mitarbeiter', 510]);
  });
});

const deviceZones = ['Europe/Berlin', 'America/New_York', 'Asia/Tokyo', 'Pacific/Kiritimati'];
describe.each(deviceZones)('month cells in %s', (zone) => {
  const hostZone = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  beforeAll(() => {
    process.env.TZ = zone;
  });
  afterAll(() => {
    process.env.TZ = hostZone;
  });

  test.each([
    ['2026-10-24', '2026-10-23T22:10:00Z', '2026-10-23T22:40:00Z'],
    ['2026-01-15', '2026-01-14T23:10:00Z', '2026-01-14T23:40:00Z'],
  ])('the cell and drop check use Berlin date %s and wall minutes', (date, start, end) => {
    const early = block({ start, end });
    const { itemsByDate, blocksByUserDate } = monthCellItemsByDate({
      jobs: [],
      blocksByUser: new Map([['u1', [early]]]),
      nameByUser: new Map(),
      nowTick: 0,
      range: { from: date, to: date },
    });
    expect(itemsByDate.get(date)).toMatchObject([{ dateIso: date, startMinutes: 10, endMinutes: 40 }]);
    expect([...blocksByUserDate.keys()]).toEqual([`u1:${date}`]);
  });

  test('an evening that ends at midnight is listed on its own day only', () => {
    const evening: TimeEntry[] = [
      { ...entry, id: 'in', timestamp: '2026-10-05T18:00:00.000Z' },
      { ...entry, id: 'out', entryType: 'clock_out', timestamp: '2026-10-05T22:00:00.000Z' },
    ];
    const { itemsByDate, blocksByUserDate } = monthCellItemsByDate({
      jobs: [],
      blocksByUser: new Map([['u1', calculateCalendarWorkBlocks(evening)]]),
      nameByUser: new Map(),
      nowTick: 0,
      range,
    });
    const listed = [...itemsByDate].map(([date, items]) => [
      date,
      items.map((item) => (item.kind === 'block' ? [item.startMinutes, item.endMinutes] : item.key)),
    ]);
    expect(listed).toEqual([['2026-10-05', [[20 * 60, 24 * 60]]]]);
    expect([...blocksByUserDate.keys()]).toEqual(['u1:2026-10-05']);
  });
});

import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getEntryDetailsPermissions } from '@/components/kalender/entry-details-permissions';
import { useEntryDetailsDisplayedBreaks } from '@/components/kalender/use-entry-details-displayed-breaks';
import { useEntryDetailsDraft } from '@/components/kalender/use-entry-details-draft';
import { useEntryDetailsSession } from '@/components/kalender/use-entry-details-session';
import type { EffectiveResponsibilityHolder } from '@/lib/responsibilities/resolution';
import type { OrgRole } from '@/lib/roles';
import { correctedEntriesInWindow } from '@/lib/time-corrections/projection';
import {
  calculateCalendarWorkBlocks,
  createSessionFromCalendarBlock,
} from '@/lib/time-tracking/calendar-blocks';
import type { TimeEntry } from '@/lib/time-tracking/types';

// docs/features/time-tracking.md, "Calendar edits": time an approved correction replaced changes only
// through a new Zeitkorrektur, so „Eintrag Details“ offers no edit of its block. A review stays offered.

const entry = (entryType: TimeEntry['entryType'], timestamp: string): TimeEntry => ({
  id: entryType,
  userId: 'employee-user',
  organizationId: 'organization',
  entryType,
  timestamp,
  isManual: true,
  jobId: null,
  status: 'pending',
  reviewedBy: null,
  reviewedAt: null,
  createdAt: timestamp,
  updatedAt: timestamp,
});

const START = entry('clock_in', '2026-10-05T06:00:00.000Z');
const END = entry('clock_out', '2026-10-05T14:00:00.000Z');
const RECORDED = [START, END];
/** An approved correction moved the start; the end still waits for its review. */
const CORRECTED: TimeEntry[] = [
  { ...START, id: 'correction:application:fact', status: 'approved', correctionApplicationId: 'application' },
  END,
];
const LIVE_SEGMENTS = CORRECTED.map((each) => ({ ...each, canonicalSegmentId: 'segment' }));
const OCTOBER_CLOSED = [{ startDate: '2026-10-01', endDate: '2026-10-31' }];

const holder = (role: 'admin' | 'buero'): EffectiveResponsibilityHolder => ({
  employeeRecordId: `${role}-record`,
  userId: `${role}-user`,
  isLastingHolder: true,
  source: { kind: 'role_default', configurationId: null, role },
});

function permissions(
  entries: readonly TimeEntry[],
  viewer: OrgRole,
  { own = false, closed = false, index = 0 }: { own?: boolean; closed?: boolean; index?: number } = {},
) {
  const block = calculateCalendarWorkBlocks([...entries])[index];
  if (!block) throw new Error('the entries make no block');
  const session = createSessionFromCalendarBlock(block);
  let result: ReturnType<typeof getEntryDetailsPermissions> | undefined;
  renderToStaticMarkup(
    createElement(function Reader() {
      result = getEntryDetailsPermissions({
        snapshot: useEntryDetailsSession(session),
        currentUserRole: viewer,
        currentUserId: own ? 'employee-user' : `${viewer}-user`,
        entryUserRole: own ? viewer : 'employee',
        closedPeriods: closed ? OCTOBER_CLOSED : [],
        approvalHolder: viewer === 'employee' ? null : holder(viewer),
      });
      return null;
    }),
  );
  if (!result) throw new Error('the block was not read');
  const { canEdit, editsByCorrectionOnly, canApprove } = result;
  return { canEdit, editsByCorrectionOnly, canApprove };
}

test('a delegate sees a closed block and its working time with only the boundary time of the next job', () => {
  const session = {
    clockIn: START,
    clockOut: null,
    jobId: null,
    durationMinutes: 45,
    boundaryAt: '2026-10-05T06:45:00.000Z',
  };
  renderToStaticMarkup(
    createElement(function Reader() {
      const snapshot = useEntryDetailsSession(session);
      const draft = useEntryDetailsDraft({ open: true, startInEditMode: false, snapshot });
      const { totalWorkMinutes } = useEntryDetailsDisplayedBreaks(snapshot, draft);
      expect(snapshot.isActiveBlock).toBe(false);
      expect(snapshot.actualClockOutEntry).toBeNull();
      expect(totalWorkMinutes).toBe(45);
      return null;
    }),
  );
});

test.each(['admin', 'buero'] as const)('%s reviews a corrected block but edits it no more', (viewer) => {
  expect(permissions(RECORDED, viewer)).toEqual({
    canEdit: true,
    editsByCorrectionOnly: false,
    canApprove: true,
  });
  expect(permissions(CORRECTED, viewer)).toEqual({
    canEdit: false,
    editsByCorrectionOnly: true,
    canApprove: true,
  });
});

test('the notice about corrected time reaches only a person who could edit the block without the correction', () => {
  expect(permissions(CORRECTED, 'admin', { own: true }).editsByCorrectionOnly).toBe(true);
  expect(permissions(CORRECTED, 'buero', { own: true }).editsByCorrectionOnly).toBe(false);
  expect(permissions(CORRECTED, 'employee', { own: true }).editsByCorrectionOnly).toBe(false);
  expect(permissions(CORRECTED, 'admin', { closed: true }).editsByCorrectionOnly).toBe(false);
  // The notice for activity segments stands alone.
  expect(permissions(LIVE_SEGMENTS, 'admin').editsByCorrectionOnly).toBe(false);
});

/** 06:00 to 12:00 (UTC) with a break from 10:00 to 11:00, as entries from before live capture. */
const olderDay = (date: string): TimeEntry[] =>
  (
    [
      ['clock_in', '06:00'],
      ['break_start', '10:00'],
      ['break_end', '11:00'],
      ['clock_out', '12:00'],
    ] as const
  ).map(([entryType, time]) => ({
    ...entry(entryType, `${date}T${time}:00.000Z`),
    id: `${date}-${entryType}`,
    status: 'approved',
  }));

/** The entries of one day as its read counts them, once a correction made work of the break of 5 October. */
const readOnceBreakIsWork = (date: string): TimeEntry[] =>
  correctedEntriesInWindow(
    olderDay(date),
    [
      {
        applicationId: 'application',
        requestId: 'request',
        appliedAt: '2026-10-07T06:00:00.000Z',
        appliedBy: 'admin-user',
        sourceFingerprint: 'fingerprint',
        sources: [{ kind: 'legacy_entry', id: '2026-10-05-break_start', version: 'version' }],
        snapshot: {
          schemaVersion: 1,
          facts: [
            {
              factId: 'fact',
              employeeRecordId: 'employee-record',
              userId: 'employee-user',
              entryType: 'break_start',
              timestamp: '2026-10-05T10:00:00.000Z',
              jobId: null,
              activityKind: 'work',
              isManual: true,
              activity: { kind: 'work', allocationKind: 'unallocated', jobId: null },
            },
          ],
        },
      },
    ],
    'organization',
    { fromMs: Date.parse(`${date}T00:00:00.000Z`), toMs: Date.parse(`${date}T20:00:00.000Z`) },
  );

// werk-flow/werkflow-planning#1241: the end of the corrected hour is stored once, as the start of the work
// after it. Deleting that work would take the hour's end too: 360 minutes would become 240.
test.each(['admin', 'buero'] as const)(
  '%s changes work beside a break that a correction made work only by a new correction',
  (viewer) => {
    const counted = readOnceBreakIsWork('2026-10-05');
    expect(calculateCalendarWorkBlocks(counted)).toHaveLength(3);
    for (const index of [0, 1, 2]) {
      expect(permissions(counted, viewer, { index })).toEqual({
        canEdit: false,
        editsByCorrectionOnly: true,
        canApprove: false,
      });
    }
  },
);

test('the block of the next day stays one block with its break, and can be edited', () => {
  const nextDay = readOnceBreakIsWork('2026-10-06');
  expect(calculateCalendarWorkBlocks(nextDay)).toHaveLength(1);
  expect(permissions(nextDay, 'admin')).toMatchObject({ canEdit: true, editsByCorrectionOnly: false });
});

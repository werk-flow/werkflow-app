import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getEntryDetailsPermissions } from '@/components/kalender/entry-details-permissions';
import { useEntryDetailsSession } from '@/components/kalender/use-entry-details-session';
import type { EffectiveResponsibilityHolder } from '@/lib/responsibilities/resolution';
import type { OrgRole } from '@/lib/roles';
import {
  calculateCalendarWorkBlocks,
  createSessionFromCalendarBlock,
} from '@/lib/time-tracking/calendar-blocks';
import type { TimeEntry } from '@/lib/time-tracking/types';

// docs/features/time-tracking.md, "Calendar edits": time an approved correction replaced changes only
// through a new Zeitkorrektur, so „Eintrag Details“ offers no edit of its block. A review stays offered.

const entry = (entryType: 'clock_in' | 'clock_out', timestamp: string): TimeEntry => ({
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
  { own = false, closed = false }: { own?: boolean; closed?: boolean } = {},
) {
  const [block] = calculateCalendarWorkBlocks([...entries]);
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

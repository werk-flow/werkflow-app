import { afterAll, beforeAll, expect, setSystemTime, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useEntryDetailsDisplayedBreaks } from '@/components/kalender/use-entry-details-displayed-breaks';
import { useEntryDetailsDraft } from '@/components/kalender/use-entry-details-draft';
import { useEntryDetailsSession } from '@/components/kalender/use-entry-details-session';
import { recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import {
  calculateCalendarWorkBlocks,
  createSessionFromCalendarBlock,
} from '@/lib/time-tracking/calendar-blocks';
import { limitedApprovalBlock } from '@/lib/time-tracking/pending-sessions';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { InteractiveCalendarSession, TimeEntry } from '@/lib/time-tracking/types';

const at = (time: string) => Date.parse(`2026-09-14T${time}:00Z`);
const now = new Date(at('14:00'));
beforeAll(() => setSystemTime(now));
afterAll(() => setSystemTime());

function mixedSession(
  end: string | null,
  mode: 'automatic' | 'manual' = 'automatic',
  other: TimeEntry[] = [],
) {
  const block = calculateCalendarWorkBlocks([
    ...other,
    recordedEntry('in', 'clock_in', at('06:00')),
    recordedEntry('pause', 'break_start', at('08:45')),
    recordedEntry('standby', 'break_end', at('09:00'), { activityKind: 'standby' }),
    recordedEntry('pause-again', 'break_start', at('10:00')),
    recordedEntry('resume', 'break_end', at('10:15')),
    ...(end ? [recordedEntry('out', 'clock_out', at(end))] : []),
  ]).find(({ startEntry }) => startEntry.id === 'in');
  if (!block) throw new Error('Standby between breaks belongs to the same calendar block.');
  return createSessionFromCalendarBlock(block, now, {
    ...getDefaultTimeTrackingSettings(block.organizationId),
    breakMode: mode,
  });
}

/** Net minutes, break minutes, and each card's UTC times. An empty edit opens the untouched draft. */
function preview(session: InteractiveCalendarSession, edit?: { start?: string; end?: string }) {
  function Preview() {
    const snapshot = useEntryDetailsSession(session);
    const draft = useEntryDetailsDraft({ open: true, startInEditMode: false, snapshot });
    const { displayedBreaks, totalBreakMinutes, totalWorkMinutes } = useEntryDetailsDisplayedBreaks(
      snapshot,
      {
        ...draft,
        isEditing: edit !== undefined,
        editedClockIn: edit?.start ? new Date(at(edit.start)) : draft.editedClockIn,
        editedClockOut: edit?.end ? new Date(at(edit.end)) : draft.editedClockOut,
      },
    );
    const ranges = displayedBreaks.map(({ breakStart, breakEnd }) =>
      [breakStart, breakEnd].map((date) => date?.toISOString().slice(11, 16)).join('–'),
    );
    return [totalWorkMinutes, totalBreakMinutes, ...ranges].join(' / ');
  }
  return renderToStaticMarkup(createElement(Preview));
}

test('editing a mixed block below six counted hours keeps the absence of an automatic break', () => {
  const session = mixedSession('12:45');
  expect(preview(session)).toBe('405 / 0');
  expect(preview(session, {})).toBe(preview(session));
});

test('moving the end across the threshold counts work on both sides of standby', () => {
  const session = mixedSession('12:45');
  expect(preview(session, { end: '13:00' })).toBe('390 / 30 / 12:30–13:00');
  expect(preview(session, { end: '12:59' })).toBe('419 / 0');
});

test('an earlier start moves the break without counting standby', () => {
  const session = mixedSession('13:30');
  expect(preview(session)).toBe('420 / 30 / 12:30–13:00');
  expect(preview(session, { start: '05:30' })).toBe('450 / 30 / 12:00–12:30');
});

test('earlier work splits the break across standby and later work can trigger it', () => {
  const session = mixedSession('10:45', 'automatic', [
    recordedEntry('early', 'clock_in', at('03:00')),
    recordedEntry('early-out', 'clock_out', at('05:45')),
    recordedEntry('later', 'clock_in', at('11:00')),
    recordedEntry('later-out', 'clock_out', at('11:10')),
  ]);
  expect(preview(session)).toBe('255 / 30 / 08:45–09:00 / 10:00–10:15');
  expect(preview(session, {})).toBe(preview(session));
  expect(preview(session, { end: '10:20' })).toBe('230 / 30 / 08:45–09:00 / 10:00–10:15');
  // Exactly six hours in the day. The later block takes the last ten minutes of the break.
  expect(preview(session, { start: '06:15', end: '10:20' })).toBe('225 / 20 / 10:00–10:20');
  expect(preview(session, { start: '06:16', end: '10:20' })).toBe('244 / 0');
});

test('a delegate sees the supplied break without needing the day or its activity kinds', () => {
  const session = limitedApprovalBlock(mixedSession('13:30'));
  expect(session.dayEntries).toBeUndefined();
  expect(preview(session)).toBe('420 / 30 / 12:30–13:00');
  expect(preview(session, {})).toBe(preview(session));
  expect(preview(session, { start: '05:30' })).toBe('450 / 30 / 12:30–13:00');
});

test('an approval projection cannot be rebuilt from recorded entries missing the standby proposal', () => {
  const session = mixedSession('13:30');
  const recorded = session.sourceEntries?.filter((entry) => entry.entryType.startsWith('clock_'));
  if (!recorded) throw new Error('The recorded block needs its two clock times.');
  const approval = { ...session, sourceEntries: recorded, dayEntries: recorded };
  expect(preview(approval, { start: '05:30' })).toBe('450 / 30 / 12:30–13:00');
});

test('a running block keeps the same automatic break through now when editing starts', () => {
  const session = mixedSession(null);
  expect(preview(session)).toBe('450 / 30 / 12:30–13:00');
  expect(preview(session, {})).toBe(preview(session));
  expect(preview(session, { start: '07:01' })).toBe('419 / 0');
});

test('manual breaks keep their stamped times on either side of standby', () => {
  const session = mixedSession('12:45', 'manual');
  expect(preview(session, {})).toBe('375 / 30 / 08:45–09:00 / 10:00–10:15');
});

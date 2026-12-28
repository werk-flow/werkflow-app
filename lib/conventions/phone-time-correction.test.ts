// check:changed scans apps/mobile/src/own-time/correction-payload.ts
import { expect, test } from 'bun:test';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import {
  editSegment,
  liveSession,
  weekSeconds,
  type LiveTime,
} from '@/lib/testing/fixtures/live-session-corrections';
import { submitTimeCorrectionSchema, validateCorrectionShape } from '@/lib/time-corrections/validation';
import { correctionPayload } from '../../apps/mobile/src/own-time/correction-payload';

// The phone writes the payload of `time.correction_request` by hand: its schema belongs to the server
// (lib/field-sync/time-correction-request.ts), which refuses a field too many. So this reads the one with the other.

test('the server takes what the phone sends for each kind of entry', () => {
  const payloadSchema = submitTimeCorrectionSchema.omit({ organizationId: true, operationId: true }).strict();
  const EMPLOYEE_RECORD = 'e1000000-0000-4000-8000-000000000001';
  for (const entryType of ['clock_in', 'clock_out', 'break_start', 'break_end'] as const) {
    const correction = {
      factId: `new-${entryType}`,
      timestamp: '2026-12-22T06:30:00.000Z',
      reason: 'Früher los.',
    };
    const entry = {
      entryType,
      jobId: 'c0000000-0000-4000-8000-000000000001',
      correctionSource: {
        kind: 'correction_application',
        id: 'b1000000-0000-4000-8000-000000000001',
        factId: 'start',
        version: '1',
      },
    };
    const sent: unknown = JSON.parse(JSON.stringify(correctionPayload(entry, EMPLOYEE_RECORD, correction)));
    const payload = payloadSchema.parse(sent);
    // Nothing the phone says is lost on the way.
    expect<unknown>(payload).toEqual(sent);
    expect(payload.proposedFacts).toEqual([
      {
        factId: correction.factId,
        employeeRecordId: EMPLOYEE_RECORD,
        entryType,
        timestamp: correction.timestamp,
        jobId: entry.jobId,
        activityKind: 'work',
      },
    ]);
    const { kind, source, proposedFacts } = payload;
    expect(
      validateCorrectionShape({ kind, hasSource: source !== null, proposedFactCount: proposedFacts.length }),
    ).toBeNull();
  }
});

test('the server moves the end of a live recording that the phone offers to correct', () => {
  // The web's Verlauf offers only the start of such time.
  const at = (day: number, hour: number) => Date.UTC(2026, 10, day, hour - 1);
  const work: TimeActivitySelection = { kind: 'work', allocationKind: 'unallocated', jobId: null };
  const seconds = (time: LiveTime | null) =>
    time && weekSeconds(time, { start: '2026-11-02', endExclusive: '2026-11-09' });
  const day: LiveTime = {
    segments: liveSession('day', at(3, 7), [
      { activity: work, until: at(3, 9) },
      { activity: work, until: at(3, 12) },
      { activity: { kind: 'break', allocationKind: 'none' }, until: at(3, 13) },
      { activity: work, until: at(3, 18) },
    ]),
    applications: [],
  };
  expect(seconds(day)).toEqual({ work: 10 * 3600, rest: 3600 });
  // The end of the shift, and the end before a switch to other work.
  expect(seconds(editSegment(day, 'day-3', 'clock_out', at(3, 16)))).toEqual({ work: 8 * 3600, rest: 3600 });
  expect(seconds(editSegment(day, 'day-0', 'clock_out', at(3, 8)))).toEqual({ work: 9 * 3600, rest: 3600 });
  const night: LiveTime = {
    segments: liveSession('night', at(4, 21), [{ activity: work, until: at(5, 3) }]),
    applications: [],
  };
  expect(seconds(editSegment(night, 'night-0', 'clock_out', at(5, 1)))).toEqual({ work: 4 * 3600, rest: 0 });
});

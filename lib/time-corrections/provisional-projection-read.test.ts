import { describe, expect, mock, test } from 'bun:test';
import { createInMemoryAdmin } from '@/lib/testing/fixtures/in-memory-admin';

// The provisional projection shows the pending corrections of the asked window. A bound that is no
// date bounds nothing, so the read fails instead of answering with every pending correction.

const ORGANIZATION = '8a000000-0000-4000-8000-000000000001';
const RECORD = '8a000000-0000-4000-8000-000000000002';
const USER = '8a000000-0000-4000-8000-000000000003';
const REQUEST = '8a000000-0000-4000-8000-000000000004';
const NIGHT_REQUEST = '8a000000-0000-4000-8000-000000000005';

const fact = (factId: string, entryType: 'clock_in' | 'clock_out', timestamp: string) => ({
  factId,
  employeeRecordId: RECORD,
  userId: USER,
  entryType,
  timestamp,
  jobId: null,
  activityKind: 'work',
  isManual: true,
});

const requestOf = (id: string) => ({
  id,
  organization_id: ORGANIZATION,
  status: 'submitted',
  subject_user_id: USER,
  subject_employee_record_id: RECORD,
  requested_by: USER,
  kind: 'add',
  current_revision: 1,
  updated_at: '2026-11-12T07:00:00.000Z',
});

const revisionOf = (requestId: string, facts: ReturnType<typeof fact>[]) => ({
  organization_id: ORGANIZATION,
  request_id: requestId,
  revision: 1,
  proposed_snapshot: { schemaVersion: 1, facts },
});

/** Berlin's midnight between 10 and 11 November 2026. */
const MIDNIGHT = '2026-11-10T23:00:00.000Z';

const tables = {
  employee_records: [{ id: RECORD, organization_id: ORGANIZATION, user_id: USER }],
  organization_members: [{ organization_id: ORGANIZATION, user_id: USER, role: 'employee' }],
  time_correction_requests: [requestOf(REQUEST), requestOf(NIGHT_REQUEST)],
  time_correction_request_revisions: [
    revisionOf(REQUEST, [
      fact('in', 'clock_in', '2026-10-14T08:00:00.000Z'),
      fact('out', 'clock_out', '2026-10-14T10:00:00.000Z'),
    ]),
    // 20:00 to 02:00, as a proposal keeps it: closed and opened again at midnight.
    revisionOf(NIGHT_REQUEST, [
      fact('evening-in', 'clock_in', '2026-11-10T19:00:00.000Z'),
      fact('evening-out', 'clock_out', MIDNIGHT),
      fact('night-in', 'clock_in', MIDNIGHT),
      fact('night-out', 'clock_out', '2026-11-11T01:00:00.000Z'),
    ]),
  ],
  time_correction_request_sources: [],
};
let clients = 0;
mock.module('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => {
    clients += 1;
    return createInMemoryAdmin(tables);
  },
}));
const { readProvisionalTimeCorrectionProjection } = await import('./provisional-projection-read');

const read = (window: { from: string; to: string }) =>
  readProvisionalTimeCorrectionProjection(
    { userId: USER, orgId: ORGANIZATION, role: 'employee', isManagerOrAbove: false },
    { ...window, userId: USER },
  );

describe('The pending corrections of a window', () => {
  test('are those inside it, and none of another day', async () => {
    const day = await read({ from: '2026-10-14T00:00:00.000Z', to: '2026-10-14T23:59:59.999Z' });
    expect(day.entries.map((entry) => entry.timestamp)).toEqual([
      '2026-10-14T08:00:00.000Z',
      '2026-10-14T10:00:00.000Z',
    ]);
    const nextDay = await read({ from: '2026-10-15T00:00:00.000Z', to: '2026-10-15T23:59:59.999Z' });
    expect(nextDay.entries).toEqual([]);
  });

  test.each([
    [
      'the day it closes, as the last of the window',
      { from: '2026-11-09T23:00:00.000Z', to: '2026-11-10T22:59:59.999Z' },
      ['clock_in 2026-11-10T19:00:00.000Z', `clock_out ${MIDNIGHT}`],
    ],
    [
      'the day it closes, in the middle of the window',
      { from: '2026-11-08T23:00:00.000Z', to: '2026-11-11T22:59:59.999Z' },
      [
        'clock_in 2026-11-10T19:00:00.000Z',
        `clock_out ${MIDNIGHT}`,
        `clock_in ${MIDNIGHT}`,
        'clock_out 2026-11-11T01:00:00.000Z',
      ],
    ],
    [
      'no window that starts at that midnight',
      { from: MIDNIGHT, to: '2026-11-11T22:59:59.999Z' },
      [`clock_in ${MIDNIGHT}`, 'clock_out 2026-11-11T01:00:00.000Z'],
    ],
  ])('give an end at midnight to %s', async (_day, window, expected) => {
    const { entries } = await read(window);
    expect(entries.map((entry) => `${entry.entryType} ${entry.timestamp}`)).toEqual(expected);
  });

  test.each([
    ['from', { from: 'gestern', to: '2026-10-15T23:59:59.999Z' }],
    ['to', { from: '2026-10-15T00:00:00.000Z', to: 'morgen' }],
  ])('fail before any read when `%s` is no date', async (_bound, window) => {
    const before = clients;
    await expect(read(window)).rejects.toThrow('window');
    expect(clients).toBe(before);
  });
});

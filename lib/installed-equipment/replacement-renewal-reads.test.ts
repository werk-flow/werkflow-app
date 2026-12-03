import { beforeEach, expect, mock, test } from 'bun:test';
import { createHash } from 'node:crypto';

const planId = '84000000-0000-4000-8000-000000000001';
const predecessorId = '84000000-0000-4000-8000-000000000002';
const replacementKey = '84000000-0000-4000-8000-000000000003';
let events: unknown[] = [];
let failed = false;
const admin = {
  from: (table: string) => {
    const filters = new Map<string, unknown>();
    const builder = {
      select: () => builder,
      order: () => builder,
      range: () => builder,
      in: () => builder,
      eq: (key: string, value: unknown) => {
        filters.set(key, value);
        return builder;
      },
      maybeSingle: async () => ({
        data: filters.get('maintenance_plan_id') === planId ? { id: 'ended' } : null,
        error: null,
      }),
      then: (resolve: (value: { data: unknown[]; error: { code: string } | null }) => void) =>
        resolve({
          data:
            table === 'maintenance_due_work_events'
              ? events
              : [{ maintenance_plan_revision_id: 'current-revision' }],
          error: failed ? { code: 'unavailable' } : null,
        }),
    };
    return builder;
  },
};
mock.module('next/cache', () => ({
  revalidatePath: () => undefined,
  updateTag: () => undefined,
  cacheTag: () => undefined,
}));
mock.module('@/lib/jobs/auth', () => ({
  authenticateAndAuthorize: async () => ({
    success: true,
    context: { orgId: 'org', userId: 'user', role: 'admin', isManagerOrAbove: true },
  }),
}));
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => admin }));
const { getReplacementRenewalDate } = await import('./actions');

function cancelled(id: string, date: string, key = replacementKey, revisionId = 'current-revision') {
  const hash = createHash('md5').update(`${key}:${id}`).digest('hex');
  return {
    maintenance_due_work_id: id,
    idempotency_key: hash,
    before_snapshot: { due_date: date, maintenance_plan_revision_id: revisionId },
  };
}
beforeEach(() => {
  failed = false;
  events = [];
});

test('a visit completed while replacement is open advances the renewal without a plan version change', async () => {
  const dateWhenOpened = '2026-12-03';
  // Completion settles the open visit. Replacement records only the obligations still outstanding.
  events = [cancelled('next-visit', '2027-12-03')];
  const result = await getReplacementRenewalDate({ planId, predecessorId, replacementKey });
  expect(result).toEqual({ success: true, nextDueDate: '2027-12-03' });
  expect(result.success && result.nextDueDate).not.toBe(dateWhenOpened);
});

test('the date comes from this replacement, also after a prior corrected replacement', async () => {
  events = [
    cancelled('old-visit', '2025-01-01', 'earlier-replacement'),
    cancelled('later-visit', '2028-02-29'),
    cancelled('first-visit', '2027-01-31'),
  ];
  expect(await getReplacementRenewalDate({ planId, predecessorId, replacementKey })).toEqual({
    success: true,
    nextDueDate: '2027-01-31',
  });
});

test('no outstanding item leaves the first due date for the office', async () => {
  expect(await getReplacementRenewalDate({ planId, predecessorId, replacementKey })).toEqual({
    success: true,
    nextDueDate: null,
  });
});

test('a missing replacement-plan event refuses a foreign or unrelated plan', async () => {
  expect(await getReplacementRenewalDate({ planId: replacementKey, predecessorId, replacementKey })).toEqual({
    success: false,
    error: 'installed_equipment_not_found',
  });
});

test('a prior revision of another Anlage cannot set the successor date', async () => {
  events = [
    cancelled('other-device-visit', '2027-03-01', replacementKey, 'older-revision'),
    cancelled('predecessor-visit', '2027-06-01'),
  ];
  expect(await getReplacementRenewalDate({ planId, predecessorId, replacementKey })).toEqual({
    success: true,
    nextDueDate: '2027-06-01',
  });
});

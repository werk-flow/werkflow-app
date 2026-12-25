import { describe, expect, test } from 'bun:test';

import {
  dedupeAttentionItems,
  isNotificationUnread,
  isWithinNotificationWindow,
  notificationWindowStartIso,
  openSinceDaysAt,
  resolveSicknessReportFacts,
  resolveVacationDecisionFacts,
  selectFollowUpAttentionRows,
  showsOverdueCallback,
  sortNotificationsNewestFirst,
  visitOrder,
} from './resolution';
import { attentionItemKey } from './types';
import type { AttentionNotification } from './types';

function makeDecisionRequest(overrides: {
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'cancelled';
  decidedAt?: string | null;
  cancelledAt?: string | null;
}) {
  return {
    status: overrides.status,
    decidedAt: overrides.decidedAt ?? null,
    cancelledAt: overrides.cancelledAt ?? null,
  };
}

function followUpCandidate(id: string, ownerUserId: string) {
  return {
    id,
    client_id: 'client-1',
    title: `Follow-up ${id}`,
    due_at: '2026-08-10T10:00:00.000Z',
    owner_user_id: ownerUserId,
  };
}

describe('selectFollowUpAttentionRows (P1-10)', () => {
  const activeManagers = new Set(['admin-1', 'buero-1']);
  const candidates = [
    followUpCandidate('own', 'admin-1'),
    followUpCandidate('other-active', 'buero-1'),
    followUpCandidate('unavailable', 'former-manager'),
  ];

  test('keeps the manager role gate explicit', () => {
    expect(selectFollowUpAttentionRows('employee', 'admin-1', candidates, activeManagers).rows).toEqual([]);
    expect(
      selectFollowUpAttentionRows('buero', 'buero-1', candidates, activeManagers).rows.map((row) => row.id),
    ).toEqual(['other-active', 'unavailable']);
  });

  test('shows own and unavailable-owner work but excludes other active owners', () => {
    const result = selectFollowUpAttentionRows('admin', 'admin-1', candidates, activeManagers);
    expect(result.capacityExceeded).toBe(false);
    expect(result.rows.map((row) => row.id)).toEqual(['own', 'unavailable']);
    expect(result.rows.map((row) => row.ownerUnavailable)).toEqual([false, true]);
  });

  test("a suspended owner's follow-up is the other managers' task until the owner is active again", () => {
    // read_attention_first_sets leaves a suspended manager out of the managers (attention_pending_sets.sql).
    const rows = [followUpCandidate('suspended', 'buero-1')];
    const seenBy = (role: 'admin' | 'buero' | 'employee', userId: string, managers: string[]) =>
      selectFollowUpAttentionRows(role, userId, rows, new Set(managers)).rows.map((row) => row.id);
    expect(seenBy('admin', 'admin-1', ['admin-1'])).toEqual(['suspended']);
    expect(seenBy('employee', 'worker-1', ['admin-1'])).toEqual([]);
    expect(seenBy('admin', 'admin-1', ['admin-1', 'buero-1'])).toEqual([]);
    expect(seenBy('buero', 'buero-1', ['admin-1', 'buero-1'])).toEqual(['suspended']);
  });

  test('accepts exactly 100 rows and rejects 101 without partial results', () => {
    const oneHundred = Array.from({ length: 100 }, (_, index) =>
      followUpCandidate(`follow-up-${index}`, 'admin-1'),
    );
    expect(selectFollowUpAttentionRows('admin', 'admin-1', oneHundred, activeManagers)).toMatchObject({
      capacityExceeded: false,
    });
    expect(
      selectFollowUpAttentionRows(
        'admin',
        'admin-1',
        [...oneHundred, followUpCandidate('overflow', 'admin-1')],
        activeManagers,
      ),
    ).toEqual({ rows: [], capacityExceeded: true });
  });

  test('applies capacity only after excluding other active owners', () => {
    const otherOwnerRows = Array.from({ length: 101 }, (_, index) =>
      followUpCandidate(`other-${index}`, 'buero-1'),
    );
    const result = selectFollowUpAttentionRows(
      'admin',
      'admin-1',
      [...otherOwnerRows, followUpCandidate('own', 'admin-1')],
      activeManagers,
    );
    expect(result.capacityExceeded).toBe(false);
    expect(result.rows.map((row) => row.id)).toEqual(['own']);
  });
});

describe('showsOverdueCallback', () => {
  test("an overdue callback is its owner's task while the owner is a manager", () => {
    const owned = { assignedTo: 'owner', ownerIsManager: true };
    expect(showsOverdueCallback(owned, 'owner')).toBe(true);
    expect(showsOverdueCallback(owned, 'colleague')).toBe(false);
  });
  test('every manager sees an overdue callback whose owner left or lost the role, or that has none', () => {
    expect(showsOverdueCallback({ assignedTo: 'former', ownerIsManager: false }, 'colleague')).toBe(true);
    expect(showsOverdueCallback({ assignedTo: null, ownerIsManager: false }, 'colleague')).toBe(true);
  });
});

describe('attentionItemKey', () => {
  test('is stable and unique per source_type + source_id', () => {
    expect(attentionItemKey({ sourceType: 'vacation_decision', sourceId: 'r1' })).toBe(
      'vacation_decision:r1',
    );
    expect(attentionItemKey({ sourceType: 'vacation_decision', sourceId: 'r1' })).toBe(
      attentionItemKey({ sourceType: 'vacation_decision', sourceId: 'r1' }),
    );
    expect(
      attentionItemKey({
        sourceType: 'vacation_request_approval',
        sourceId: 'r1',
      }),
    ).not.toBe(attentionItemKey({ sourceType: 'vacation_decision', sourceId: 'r1' }));
  });
});

describe('dedupeAttentionItems', () => {
  test('collapses the same identity from multiple derivation paths to one item', () => {
    // A substitute who is also role-eligible must never see a request twice.
    const items = [
      { sourceType: 'vacation_request_approval' as const, sourceId: 'r1' },
      { sourceType: 'vacation_request_approval' as const, sourceId: 'r1' },
      { sourceType: 'vacation_request_approval' as const, sourceId: 'r2' },
    ];
    const deduped = dedupeAttentionItems(items);
    expect(deduped).toHaveLength(2);
    expect(deduped.map((item) => item.sourceId)).toEqual(['r1', 'r2']);
  });

  test('keeps items of different types with the same source id distinct', () => {
    const items = [
      { sourceType: 'vacation_request_approval' as const, sourceId: 'r1' },
      { sourceType: 'vacation_decision' as const, sourceId: 'r1' },
    ];
    expect(dedupeAttentionItems(items)).toHaveLength(2);
  });

  test('preserves order (first occurrence wins)', () => {
    const items = [
      { sourceType: 'client_request_open' as const, sourceId: 'b' },
      { sourceType: 'client_request_open' as const, sourceId: 'a' },
      { sourceType: 'client_request_open' as const, sourceId: 'b' },
    ];
    expect(dedupeAttentionItems(items).map((item) => item.sourceId)).toEqual(['b', 'a']);
  });
});

describe('resolveVacationDecisionFacts', () => {
  test('pending and withdrawn requests produce no notification', () => {
    expect(resolveVacationDecisionFacts(makeDecisionRequest({ status: 'pending' }))).toBeNull();
    expect(resolveVacationDecisionFacts(makeDecisionRequest({ status: 'withdrawn' }))).toBeNull();
  });

  test('approval and rejection version on the decision timestamp', () => {
    const approved = resolveVacationDecisionFacts(
      makeDecisionRequest({
        status: 'approved',
        decidedAt: '2026-08-07T10:00:00Z',
      }),
    );
    expect(approved).toEqual({
      status: 'approved',
      stateVersion: 'approved:2026-08-07T10:00:00Z',
      occurredAt: '2026-08-07T10:00:00Z',
    });

    const rejected = resolveVacationDecisionFacts(
      makeDecisionRequest({
        status: 'rejected',
        decidedAt: '2026-08-07T11:00:00Z',
      }),
    );
    expect(rejected?.status).toBe('rejected');
    expect(rejected?.stateVersion).toBe('rejected:2026-08-07T11:00:00Z');
  });

  test('cancellation of an approved request changes the version of the SAME item', () => {
    // Deduplication contract: approve → cancel is one notification whose
    // state version moves, never a second notification row.
    const approved = resolveVacationDecisionFacts(
      makeDecisionRequest({
        status: 'approved',
        decidedAt: '2026-08-07T10:00:00Z',
      }),
    );
    const cancelled = resolveVacationDecisionFacts(
      makeDecisionRequest({
        status: 'cancelled',
        decidedAt: '2026-08-07T10:00:00Z',
        cancelledAt: '2026-08-08T09:00:00Z',
      }),
    );
    expect(cancelled?.status).toBe('cancelled');
    expect(cancelled?.occurredAt).toBe('2026-08-08T09:00:00Z');
    expect(cancelled?.stateVersion).not.toBe(approved?.stateVersion);
  });

  test('decision states without their timestamp produce no notification', () => {
    expect(
      resolveVacationDecisionFacts(makeDecisionRequest({ status: 'approved', decidedAt: null })),
    ).toBeNull();
    expect(
      resolveVacationDecisionFacts(makeDecisionRequest({ status: 'cancelled', cancelledAt: null })),
    ).toBeNull();
  });
});

describe('isNotificationUnread', () => {
  test('unread without a marker, read at exactly the seen version', () => {
    expect(isNotificationUnread('approved:t1', null)).toBe(true);
    expect(isNotificationUnread('approved:t1', 'approved:t1')).toBe(false);
  });

  test('a domain state change makes the item unread again', () => {
    // The user read the approval; the later cancellation must resurface it.
    expect(isNotificationUnread('cancelled:t2', 'approved:t1')).toBe(true);
  });
});

describe('isWithinNotificationWindow', () => {
  test('recent decisions are inside, old ones outside', () => {
    expect(isWithinNotificationWindow('2026-08-01T10:00:00Z', '2026-08-07')).toBe(true);
    expect(isWithinNotificationWindow('2026-01-01T10:00:00Z', '2026-08-07')).toBe(false);
  });

  test('the boundary day is inclusive and DST-independent', () => {
    // Exactly NOTIFICATION_WINDOW_DAYS ago at the UTC day start.
    const businessToday = '2026-08-07';
    const boundary = notificationWindowStartIso(businessToday);
    expect(isWithinNotificationWindow(boundary, businessToday)).toBe(true);
    expect(isWithinNotificationWindow(new Date(Date.parse(boundary) - 1).toISOString(), businessToday)).toBe(
      false,
    );
  });

  test('unparseable timestamps are excluded, not crashing', () => {
    expect(isWithinNotificationWindow('not-a-date', '2026-08-07')).toBe(false);
  });
});

describe('openSinceDaysAt', () => {
  test('same business day is 0, yesterday is 1', () => {
    expect(openSinceDaysAt('2026-08-07T10:00:00.000Z', '2026-08-07')).toBe(0);
    expect(openSinceDaysAt('2026-08-06T10:00:00.000Z', '2026-08-07')).toBe(1);
  });

  test('month boundaries count calendar days', () => {
    expect(openSinceDaysAt('2026-07-28T10:00:00.000Z', '2026-08-07')).toBe(10);
  });

  test('a future instant clamps to 0 instead of going negative', () => {
    expect(openSinceDaysAt('2026-08-09T10:00:00.000Z', '2026-08-07')).toBe(0);
  });

  test('an approval submitted late in the Berlin evening counts that Berlin day, not the next UTC day', () => {
    // 23:30 Berlin (CEST) on 6 August is 21:30 UTC on the same day.
    expect(openSinceDaysAt('2026-08-06T21:30:00.000Z', '2026-08-07')).toBe(1);
    // 00:30 Berlin on 7 August is still 6 August in UTC.
    expect(openSinceDaysAt('2026-08-06T22:30:00.000Z', '2026-08-07')).toBe(0);
  });

  test('six weeks of waiting read as 42 days', () => {
    expect(openSinceDaysAt('2026-09-26T08:00:00.000Z', '2026-11-07')).toBe(42);
  });
});

describe('sortNotificationsNewestFirst', () => {
  test('orders by occurrence time descending without mutating the input', () => {
    const older: AttentionNotification = {
      sourceType: 'vacation_decision',
      sourceId: 'r1',
      status: 'approved',
      startDate: '2026-08-10',
      endDate: '2026-08-10',
      dayPortion: 'full',
      comment: null,
      stateVersion: 'approved:2026-08-01T10:00:00Z',
      occurredAt: '2026-08-01T10:00:00Z',
      unread: false,
    };
    const newer: AttentionNotification = {
      ...older,
      sourceId: 'r2',
      stateVersion: 'approved:2026-08-05T10:00:00Z',
      occurredAt: '2026-08-05T10:00:00Z',
    };
    const input = [older, newer];
    const sorted = sortNotificationsNewestFirst(input);
    expect(sorted.map((notification) => notification.sourceId)).toEqual(['r2', 'r1']);
    expect(input.map((notification) => notification.sourceId)).toEqual(['r1', 'r2']);
  });
});

describe('resolveSicknessReportFacts (P1-08)', () => {
  const baseReport = {
    status: 'reported' as const,
    startDate: '2026-08-03',
    endDate: null,
    dayPortion: 'full' as const,
    updatedAt: '2026-08-03T06:45:00Z',
    cancelledAt: null,
  };

  test('the version is built from the availability-relevant facts', () => {
    const facts = resolveSicknessReportFacts(baseReport);
    expect(facts.status).toBe('reported');
    expect(facts.stateVersion).toBe('reported:2026-08-03:open:full');
    expect(facts.occurredAt).toBe('2026-08-03T06:45:00Z');
  });

  test('setting the end date changes the version (correction re-surfaces the same item)', () => {
    const before = resolveSicknessReportFacts(baseReport);
    const after = resolveSicknessReportFacts({
      ...baseReport,
      endDate: '2026-08-05',
      updatedAt: '2026-08-05T14:00:00Z',
    });
    expect(after.stateVersion).toBe('reported:2026-08-03:2026-08-05:full');
    expect(after.stateVersion).not.toBe(before.stateVersion);
  });

  test('evidence-only bookkeeping keeps the version stable', () => {
    // Evidence fields are deliberately not version inputs: only updatedAt
    // differs, the version must not move and the item stays read.
    const before = resolveSicknessReportFacts(baseReport);
    const after = resolveSicknessReportFacts({
      ...baseReport,
      updatedAt: '2026-08-04T10:00:00Z',
    });
    expect(after.stateVersion).toBe(before.stateVersion);
  });

  test('cancellation changes the version and occurredAt uses the cancellation time', () => {
    const facts = resolveSicknessReportFacts({
      ...baseReport,
      status: 'cancelled',
      updatedAt: '2026-08-06T09:00:00Z',
      cancelledAt: '2026-08-06T08:59:00Z',
    });
    expect(facts.stateVersion).toBe('cancelled:2026-08-03:open:full');
    expect(facts.occurredAt).toBe('2026-08-06T08:59:00Z');
  });

  test('one report seen by both audiences deduplicates to one item', () => {
    const shared = {
      sourceType: 'sickness_report' as const,
      sourceId: 'report-1',
    };
    // The own-flavored item is listed first by the derivation, so
    // deduplication keeps it (production field, not an invented one).
    const deduped = dedupeAttentionItems([
      { ...shared, isOwn: true },
      { ...shared, isOwn: false },
    ]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0]?.isOwn).toBe(true);
  });
});

test("dispatches to acknowledge come by their day in Berlin, an all-day visit before that day's times", () => {
  const visit = (sourceId: string, startAt: string | null, startDate: string | null) => ({
    sourceId,
    startAt,
    startDate,
  });
  // 00:30 on 2 June in Berlin is still 1 June in UTC.
  const inOrder = [
    visit('f', '2026-06-01T20:00:00+00:00', null),
    visit('e', null, '2026-06-02'),
    visit('d', '2026-06-01T22:30:00+00:00', null),
    visit('b', '2026-06-02T06:00:00+00:00', null),
    visit('c', '2026-06-02T06:00:00.5+00:00', null),
    visit('a', null, '2026-06-03'),
  ];
  expect(
    inOrder.toReversed().toSorted((left, right) => visitOrder(left).localeCompare(visitOrder(right))),
  ).toEqual(inOrder);
});

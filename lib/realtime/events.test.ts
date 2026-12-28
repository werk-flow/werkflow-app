import { describe, expect, test } from 'bun:test';

import {
  isEventForRow,
  isRealtimeTable,
  shouldScheduleRealtimeRefresh,
  normalizeRealtimeDeletion,
  type RealtimeChangeEvent,
} from './events';

function event(
  eventType: RealtimeChangeEvent['eventType'],
  row: Record<string, unknown> | null,
): RealtimeChangeEvent {
  return {
    table: 'client_requests',
    eventType,
    new: eventType === 'DELETE' ? null : row,
    old: eventType === 'DELETE' ? row : null,
  };
}

test('the wildcard routes only known view tables', () => {
  expect(isRealtimeTable('profile_signals')).toBe(true);
  for (const name of ['profiles', 'realtime_deletions', 'future_table', null]) {
    expect(isRealtimeTable(name)).toBe(false);
  }
});

describe('Realtime refresh event handling', () => {
  const clientFilter = (change: RealtimeChangeEvent) => {
    const row = change.new ?? change.old;
    return row?.client_id === 'client-1';
  };

  test('visibility refreshes bypass row filters', () => {
    expect(
      shouldScheduleRealtimeRefresh(
        { table: 'client_requests', eventType: 'UPDATE', new: null, old: null },
        clientFilter,
      ),
    ).toBe(true);
  });

  test('DELETE events remain filterable from their old row', () => {
    expect(shouldScheduleRealtimeRefresh(event('DELETE', { client_id: 'client-1' }), clientFilter)).toBe(
      true,
    );
  });
});

// A view of one row (a Servicefall's detail, a work's attached requests)
// refreshes for that row, never for another row of the same table.
describe('the view of one row', () => {
  const forWork = (change: RealtimeChangeEvent) => isEventForRow(change, 'work-1');

  test('an update of another row does not refresh it', () => {
    expect(shouldScheduleRealtimeRefresh(event('UPDATE', { id: 'work-2' }), forWork)).toBe(false);
    expect(shouldScheduleRealtimeRefresh(event('DELETE', { id: 'work-2' }), forWork)).toBe(false);
  });

  test('its own row and a change without a row id refresh it', () => {
    expect(shouldScheduleRealtimeRefresh(event('UPDATE', { id: 'work-1' }), forWork)).toBe(true);
    expect(shouldScheduleRealtimeRefresh(event('DELETE', { organization_id: 'org-1' }), forWork)).toBe(true);
  });
});

describe('authorized deletion transport', () => {
  const organization = '10000000-0000-0000-0000-000000000001';
  const row = '20000000-0000-0000-0000-000000000001';
  test('retains the existing minimal DELETE shape without copying extra fields', () => {
    expect(
      normalizeRealtimeDeletion(
        { table_name: 'clients', row_id: row, organization_id: organization, secret: 'never forwarded' },
        organization,
      ),
    ).toEqual({
      table: 'clients',
      eventType: 'DELETE',
      new: null,
      old: { id: row, organization_id: organization },
    });
  });
  test('accepts a hand-made production row id whose version and variant nibbles are zero', () => {
    const handMade = 'b2000001-0000-0000-0000-000000000001';
    expect(
      normalizeRealtimeDeletion(
        { table_name: 'clients', row_id: handMade, organization_id: organization },
        organization,
      )?.old,
    ).toEqual({ id: handMade, organization_id: organization });
  });
  test('rejects wrong organizations, unknown tables and malformed identities', () => {
    for (const value of [
      null,
      {},
      { table_name: 'realtime_deletions', row_id: row, organization_id: organization },
      { table_name: 'clients', row_id: row, organization_id: 'foreign' },
      { table_name: 'clients', row_id: 'invalid', organization_id: organization },
    ]) {
      expect(normalizeRealtimeDeletion(value, organization)).toBeNull();
    }
  });
  test('a profile or membership deletion reaches the person even before the first signal', () => {
    for (const table_name of ['profiles', 'profile_signals']) {
      expect(
        normalizeRealtimeDeletion({ table_name, row_id: row, organization_id: organization }, organization),
      ).toEqual({
        table: 'profile_signals',
        eventType: 'DELETE',
        new: null,
        old: { id: row, organization_id: organization },
      });
    }
  });
  test('organization-keyed tables use the same contract', () => {
    for (const table of ['organization_settings', 'organization_qualification_settings'] as const) {
      expect(
        normalizeRealtimeDeletion(
          { table_name: table, row_id: organization, organization_id: organization },
          organization,
        )?.table,
      ).toBe(table);
    }
  });
});

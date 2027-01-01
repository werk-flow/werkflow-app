import { describe, expect, test } from 'bun:test';

import type { RealtimeChangeEvent } from '@/lib/realtime/events';
import { customerRelatedRecords, isCustomerDetailEvent } from './detail-refresh';
import type { ClientSiteRole } from './site-roles';

const page = 'hausverwaltung';
const role: ClientSiteRole = {
  id: 'role-1',
  siteId: 'site-of-weg',
  siteName: 'Haus Lindenstraße',
  siteAddress: 'Lindenstraße 5, 10115 Berlin',
  siteSourceNumber: null,
  siteIsActive: true,
  siteClientId: 'weg',
  siteClientName: 'WEG Lindenstraße 5',
  holderClientId: page,
  holderName: 'Hausverwaltung Lindenhof GmbH',
  holderArchived: false,
  role: 'hausverwaltung',
  startsOn: null,
  endsOn: null,
};
const related = customerRelatedRecords([role], [{ id: 'job-of-project' }], [{ id: 'open-request' }]);
const update = (table: RealtimeChangeEvent['table'], row: Record<string, unknown>): RealtimeChangeEvent => ({
  table,
  eventType: 'UPDATE',
  new: row,
  old: null,
});

describe('a customer page hears the changes its roles show', () => {
  test('a rename of the owner it manages for and an address change of a managed Einsatzort refresh it', () => {
    expect(isCustomerDetailEvent(update('clients', { id: 'weg' }), page, related)).toBe(true);
    expect(
      isCustomerDetailEvent(update('client_sites', { id: 'site-of-weg', client_id: 'weg' }), page, related),
    ).toBe(true);
    expect(
      isCustomerDetailEvent(
        update('client_site_roles', { client_id: 'weg', holder_client_id: page }),
        page,
        related,
      ),
    ).toBe(true);
  });

  test('a visit of its work and an Anfrage given to another customer refresh it', () => {
    const visit = (jobId: string | null) => update('planning_occurrences', { id: 'visit', job_id: jobId });
    expect(isCustomerDetailEvent(visit('job-of-project'), page, related)).toBe(true);
    expect(isCustomerDetailEvent(visit('other-job'), page, related)).toBe(false);
    expect(isCustomerDetailEvent(visit(null), page, related)).toBe(false);
    const request = (id: string) => update('client_requests', { id, client_id: 'weg' });
    expect(isCustomerDetailEvent(request('open-request'), page, related)).toBe(true);
    expect(isCustomerDetailEvent(request('other-request'), page, related)).toBe(false);
  });

  test('a member who loses access refreshes it, because they can no longer own a follow-up', () => {
    expect(
      isCustomerDetailEvent(update('personnel_access_lifecycles', { id: 'lifecycle' }), page, related),
    ).toBe(true);
  });

  test('an unrelated customer or Einsatzort leaves it alone', () => {
    expect(isCustomerDetailEvent(update('clients', { id: 'other' }), page, related)).toBe(false);
    expect(
      isCustomerDetailEvent(update('client_sites', { id: 'other-site', client_id: 'other' }), page, related),
    ).toBe(false);
  });
});

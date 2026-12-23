import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import type { Database } from '@werkflow/database-types';

const organizationId = '10000000-0000-4000-8000-000000000001';
const foreignOrg = '10000000-0000-4000-8000-000000000002';
const clientId = '10000000-0000-4000-8000-000000000003';
let authenticated = true;
let role: 'admin' | 'buero' | 'employee' | null = 'admin';
let protectedReads = 0;
let failSelection = false;
let malformedRows = false;
let foreignRows = false;
let selectedIds = [clientId];
let archivedView = false;
const row: Database['public']['Tables']['clients']['Row'] = {
  id: clientId,
  organization_id: organizationId,
  name: 'Seite zwei',
  client_type: 'privat',
  invoice_email: null,
  invoice_delivery: 'email',
  customer_number: null,
  source_number: null,
  archived_at: null,
  email: null,
  phone: null,
  address: null,
  notes: null,
  created_at: '2026-09-12T00:00:00Z',
  updated_at: '2026-09-12T00:00:00Z',
};
mock.module('server-only', () => ({}));
mock.module('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: organizationId }) }) }));
mock.module('next/cache', () => ({ unstable_cache: (read: unknown) => read }));
mock.module('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: authenticated ? { id: 'caller' } : null }, error: null }),
    },
  }),
}));
/** The one customer-page read: the selected page of ids, the total and the hydrated rows. */
async function listCustomerPage(name: string, input: Record<string, unknown>) {
  protectedReads++;
  assert.equal(name, 'list_customer_page');
  assert.deepEqual(input, {
    p_organization_id: organizationId,
    p_search: 'Kontakt',
    p_page: 2,
    p_page_size: 50,
    p_archived: archivedView,
  });
  return {
    data: {
      ids: selectedIds,
      total: 61,
      clients: malformedRows
        ? [{}]
        : selectedIds.map(() => ({
            id: row.id,
            organizationId: foreignRows ? foreignOrg : organizationId,
            name: row.name,
            clientType: row.client_type,
            customerNumber: row.customer_number,
            invoiceEmail: null,
            invoiceDelivery: 'email',
            email: row.email,
            phone: row.phone,
            address: row.address,
            notes: row.notes,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            matchedSites: [],
            matchedSiteTotal: 0,
          })),
    },
    error: failSelection ? { message: 'private provider detail' } : null,
  };
}

/** Every other table read; the clients table must stay unread. */
function tableQuery(table: string) {
  assert.notEqual(table, 'clients', 'customer hydration must not add a second network request');
  const query = {
    select: () => query,
    not: () => query,
    order: () => query,
    limit: () => query,
    eq: (column: string, value: string) => {
      if (table === 'clients') {
        assert.equal(column, 'organization_id');
        assert.equal(value, organizationId);
      }
      return query;
    },
    in: (column: string, values: string[]) => {
      assert.equal(column, 'id');
      assert.deepEqual(values, selectedIds);
      return query;
    },
    then: (resolve: (result: { error: { message: string } | null; data: unknown[] }) => void) => {
      if (table === 'clients') protectedReads++;
      resolve({
        error: table === 'clients' && malformedRows ? { message: 'private provider detail' } : null,
        data:
          table === 'clients'
            ? [row]
            : role
              ? [
                  {
                    organization_id: organizationId,
                    role,
                    joined_at: '2026-01-01',
                    organizations: {
                      id: organizationId,
                      name: 'Fixture company',
                      unique_code: 'fixture',
                      employee_records: [],
                    },
                  },
                ]
              : [],
      });
    },
  };
  return query;
}

mock.module('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => ({ rpc: listCustomerPage, from: tableQuery }),
}));

const { GET } = await import('@/app/api/customer-page/route');
const request = (org = organizationId, view = 'aktiv'): Request =>
  new Request(
    `http://localhost/api/customer-page?${new URLSearchParams({ organizationId: org, page: '2', search: 'Kontakt', view })}`,
  );
async function check(input: Request, status: number): Promise<unknown> {
  const response = await GET(input);
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const body: unknown = await response.json();
  assert.ok(!JSON.stringify(body).includes('private provider detail'));
  return body;
}
authenticated = false;
await check(request(), 401);
authenticated = true;
role = null;
await check(request(), 403);
role = 'employee';
await check(request(), 403);
role = 'admin';
await check(request(foreignOrg), 403);
for (const input of [
  request('invalid'),
  new Request(`${request().url}&page=3`),
  new Request(request().url.replace('page=2', 'page=0')),
  new Request(request().url.replace('page=2', 'page=1.5')),
  request(organizationId, 'alle'),
  new Request(`${request().url}&view=archiviert`),
])
  await check(input, 400);
assert.equal(protectedReads, 0, 'invalid or unauthorized requests cannot reach protected rows');
const expectedPage = {
  clients: [
    {
      id: clientId,
      organizationId,
      name: row.name,
      clientType: row.client_type,
      customerNumber: null,
      invoiceEmail: null,
      invoiceDelivery: 'email',
      email: null,
      phone: null,
      address: null,
      notes: null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      matchedSites: [],
      matchedSiteTotal: 0,
    },
  ],
  total: 61,
};
for (const allowedRole of ['admin', 'buero'] as const) {
  role = allowedRole;
  assert.deepEqual(await check(request(), 200), expectedPage);
}
const previousReads = protectedReads;
role = null;
await check(request(), 403);
assert.equal(protectedReads, previousReads, 'later revocation must not reuse permission');
role = 'admin';
failSelection = true;
await check(request(), 500);
failSelection = false;
malformedRows = true;
await check(request(), 500);
malformedRows = false;
foreignRows = true;
await check(request(), 500);
foreignRows = false;
// An open tab of the previous release asks without a view and gets the active list.
assert.deepEqual(await check(new Request(request().url.replace('&view=aktiv', '')), 200), expectedPage);
archivedView = true;
assert.deepEqual(await check(request(organizationId, 'archiviert'), 200), expectedPage);
archivedView = false;
selectedIds = [];
assert.deepEqual(await check(request(), 200), { clients: [], total: 61 });

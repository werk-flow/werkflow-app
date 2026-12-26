// Readers that only need a count or „is there one“, over the real database
// client while the database answers 404. A `head: true` request gets that
// answer without a body, and the client then reports no error, so each reader
// must ask for a row: its failure is a failure, never „there are none“.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import { installActionWorld, signInAs } from './action-boundary-world';

const templateId = '8a000000-0000-4000-8000-000000000001';
const versionId = '8a000000-0000-4000-8000-000000000002';
const jobId = '8a000000-0000-4000-8000-000000000003';
const userId = '8a000000-0000-4000-8000-000000000004';

const rowsByTable: Record<string, object[]> = {
  work_templates: [{ id: templateId, current_published_version_id: versionId }],
  work_template_versions: [
    {
      id: versionId,
      template_id: templateId,
      version_number: 1,
      status: 'published',
      name: 'Heizungswartung',
      description: null,
      updated_at: '2026-10-01T08:00:00.000Z',
    },
  ],
  work_template_items: [{ id: templateId }],
  organization_members: [{ user_id: userId }],
  rate_limit_attempts: [{ id: 1 }],
};
let unreadable = '';

/** PostgREST's answer: rows with their count, 416 past the last order, 404 for the unreadable table. */
async function answer(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : input);
  const table = url.pathname.split('/').at(-1) ?? '';
  const refuse = (status: number, code: string) =>
    new Response(init?.method === 'HEAD' ? null : JSON.stringify({ code, message: 'refused' }), { status });
  if (Number(url.searchParams.get('offset') ?? 0) > 0) return refuse(416, 'PGRST103');
  if (table === unreadable) return refuse(404, 'PGRST205');
  const rows = rowsByTable[table] ?? [];
  const range = rows.length > 0 ? `0-${rows.length - 1}` : '*';
  return new Response(init?.method === 'HEAD' ? null : JSON.stringify(rows), {
    status: 200,
    headers: { 'content-type': 'application/json', 'content-range': `${range}/${rows.length}` },
  });
}

const world = installActionWorld({});
const client = createClient('https://database.test', 'key', {
  global: { fetch: Object.assign(answer, { preconnect: () => undefined }) },
});
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => client }));
mock.module('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => client }));
// The other health checks reach no provider from here; only the database check is read below.
globalThis.fetch = Object.assign(async () => new Response(null, { status: 503 }), {
  preconnect: () => undefined,
});

const logged: unknown[][] = [];
console.error = (...parts: unknown[]) => {
  logged.push(parts);
};

const { runAppHealthChecks } = await import('@/lib/health/app-checks');
const { readPurchaseOrderPage } = await import('@/lib/inventory/order-reads');
const { userHasOrganizations } = await import('@/lib/subscription/helpers');
const { getWorkTemplatePreview } = await import('@/lib/work-templates/actions');

const readOrders = () => readPurchaseOrderPage({ orderState: 'all', supplier: 'all' }, 2);
const readPreview = () => getWorkTemplatePreview({ versionId, targetType: 'job', jobId });
const readHealth = async () => (await runAppHealthChecks()).checks.supabase_secret_key;

signInAs(world, 'admin');
const preview = await readPreview();
assert.ok(preview.success, 'the preview reads');
assert.equal(preview.data.itemCount, 1);
assert.equal(preview.data.evidenceCount, 0, 'an empty table counts zero');
assert.deepEqual(await readOrders(), { success: true, orders: { status: 'loaded', rows: [], total: 0 } });
assert.equal(await userHasOrganizations(userId), true);
assert.equal(await readHealth(), 'ok');

async function whileUnreadable<Value>(table: string, read: () => Promise<Value>): Promise<Value> {
  logged.length = 0;
  unreadable = table;
  try {
    return await read();
  } finally {
    unreadable = '';
    assert.ok(JSON.stringify(logged).includes('PGRST205'), `${table}: the failure is logged with its code`);
  }
}
for (const table of ['work_template_items', 'work_template_capability_requirements'])
  assert.deepEqual(
    await whileUnreadable(table, readPreview),
    { success: false, error: 'load_failed' },
    table,
  );
assert.deepEqual(await whileUnreadable('inventory_purchase_orders', readOrders), {
  success: true,
  orders: { status: 'failed' },
});
await assert.rejects(
  whileUnreadable('organization_members', () => userHasOrganizations(userId)),
  { name: 'SubscriptionReadError' },
);
assert.equal(await whileUnreadable('rate_limit_attempts', readHealth), 'failed');

// The real GET /api/buchhaltung over the action world: only Admin and Büro of the batch's organization
// download its files. An employee, a signed-out caller and a member of another organization are refused
// before the database is asked, a foreign batch is not found, and no refusal or log carries a value.
import assert from 'node:assert/strict';
import { spyOn } from 'bun:test';
import { buildStoredZip } from '@/lib/format/csv-zip';
import { SKR03_EXPORT } from './accounting-export';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';

const world = installActionWorld({});
const logged = spyOn(console, 'error').mockImplementation(() => {});
const { accountingExportFiles } = await import('@/lib/datev/export-files');
const route = await import('@/app/api/buchhaltung/route');

async function download(query = `?stapel=${SKR03_EXPORT.id}`): Promise<Response> {
  world.rpcCalls.length = 0;
  const response = await route.GET(new Request(`http://localhost/api/buchhaltung${query}`));
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  return response;
}
async function expectRefusal(status: number, answer: object, query?: string): Promise<void> {
  const response = await download(query);
  const given: unknown = await response.json();
  assert.deepEqual({ status: response.status, answer: given }, { status, answer });
  assert.equal(response.headers.get('Content-Disposition'), null);
}
const expectDatabaseNotAsked = (): void => assert.deepEqual(world.rpcCalls, []);

// The database holds the batch in organization A only, as get_accounting_export does.
world.rpc = ({ args }) =>
  args.p_organization_id === ORGANIZATION_A && args.p_export_id === SKR03_EXPORT.id
    ? { data: SKR03_EXPORT, error: null }
    : { data: null, error: { code: 'P0001', message: 'accounting_export_not_found' } };

// Signed out, an employee, no membership: the database is not asked, whatever the query names.
world.callerId = null;
await expectRefusal(401, { error: 'not_authenticated' });
expectDatabaseNotAsked();
signInAs(world, 'employee');
for (const query of [undefined, '', `?stapel=${SKR03_EXPORT.id}&organizationId=${ORGANIZATION_B}`]) {
  await expectRefusal(403, { error: 'not_authorized' }, query);
  expectDatabaseNotAsked();
}
signInAs(world, null);
world.callerId = CALLER_ID;
await expectRefusal(403, { error: 'no_active_org' });
expectDatabaseNotAsked();

const files = accountingExportFiles(SKR03_EXPORT);
assert.ok(files.success);
const zip = Buffer.from(buildStoredZip(files.files));
for (const role of ['admin', 'buero'] as const) {
  // The organization comes from the membership: a foreign batch is not found, also when the query names its owner.
  signInAs(world, role, ORGANIZATION_B);
  await expectRefusal(
    404,
    { error: 'accounting_export_not_found' },
    `?stapel=${SKR03_EXPORT.id}&organizationId=${ORGANIZATION_A}`,
  );
  assert.equal(world.rpcCalls[0]?.args.p_organization_id, ORGANIZATION_B);

  signInAs(world, role);
  for (const query of ['', '?stapel=', '?stapel=3']) {
    await expectRefusal(400, { error: 'invalid_input' }, query);
    expectDatabaseNotAsked();
  }

  // The same batch gives the same bytes, one file per DATEV format in one ZIP.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await download();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'application/zip');
    assert.equal(
      response.headers.get('Content-Disposition'),
      'attachment; filename="DATEV_3_2026-01-01_2026-01-31.zip"',
    );
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(zip), role);
    assert.deepEqual(world.rpcCalls, [
      {
        name: 'get_accounting_export',
        args: { p_actor_id: CALLER_ID, p_organization_id: ORGANIZATION_A, p_export_id: SKR03_EXPORT.id },
      },
    ]);
  }
}
assert.equal(logged.mock.calls.length, 0, 'a refused caller or batch is no fault');

// A batch that covers more than issued invoices gives no part of itself, and that is no fault either.
world.rpc = () => ({
  data: { ...SKR03_EXPORT, covered_kinds: ['customer_invoice', 'supplier_payment'] },
  error: null,
});
await expectRefusal(409, { error: 'accounting_export_kind_not_supported' });
assert.equal(logged.mock.calls.length, 0);

// What the database should have stopped is a fault: logged, and answered with places only.
world.rpc = () => ({ data: { ...SKR03_EXPORT, totals: {} }, error: null });
await expectRefusal(500, { error: 'accounting_export_totals_differ' });
const [company, person] = SKR03_EXPORT.partners;
world.rpc = () => ({
  data: { ...SKR03_EXPORT, partners: [company, { ...person, city: 'Łódź' }] },
  error: null,
});
await expectRefusal(500, {
  error: 'datev_values_refused',
  file: 'accounts',
  refusals: [{ code: 'character_not_allowed', field: 'city', row: 1 }],
});
world.rpc = () => ({ data: { ...SKR03_EXPORT, partners: [{ name: 'Mustermann' }] }, error: null });
await expectRefusal(503, { error: 'unavailable' });

// A role that ended meanwhile keeps its code; any other failure of the database stays without its message.
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'not_authorized' } });
await expectRefusal(403, { error: 'not_authorized' });
world.rpc = () => ({ data: null, error: { code: '08006', message: 'Hausverwaltung Eiche' } });
await expectRefusal(503, { error: 'load_failed' });

assert.equal(logged.mock.calls.length, 4);
assert.doesNotMatch(JSON.stringify(logged.mock.calls), /Mustermann|Eiche|Łódź|RE-2026/);

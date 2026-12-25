// The office's settlement of a refused phone operation, through the real
// Server Action (settleRefusedPhoneWork): a malformed id, an employee, a
// person whose membership ended and one whose access is suspended are refused
// before the database, another organization's record is not found and stays
// open, Büro and Admin settle their own organization's record once under their
// own id, and a write that did not complete is a failure, never a settled record.
// supabase/tests/field_sync_refusals.sql proves the database function's own refusals.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';

const ownRefusal = '8e000000-0000-4000-8000-000000000201';
const otherOwnRefusal = '8e000000-0000-4000-8000-000000000202';
const foreignRefusal = '8e000000-0000-4000-8000-000000000203';

const world = installActionWorld({
  field_sync_refusals: [
    { id: ownRefusal, organization_id: ORGANIZATION_A, settled_at: null, settled_by: null },
    { id: otherOwnRefusal, organization_id: ORGANIZATION_A, settled_at: null, settled_by: null },
    { id: foreignRefusal, organization_id: ORGANIZATION_B, settled_at: null, settled_by: null },
  ],
});
/** The database function over the world's records: it finds a record only in the organization the call names. */
const settle: typeof world.rpc = ({ name, args }) => {
  assert.equal(name, 'settle_field_sync_refusal');
  const record = tableRows(world, 'field_sync_refusals').find(
    (row) => row.id === args.p_refusal_id && row.organization_id === args.p_organization_id,
  );
  if (!record) return { data: null, error: { code: 'P0001', message: 'not_found' } };
  if (record.settled_at === null) {
    record.settled_at = '2026-11-10T08:00:00.000Z';
    record.settled_by = args.p_actor_id;
  }
  return { data: record.settled_at, error: null };
};
world.rpc = settle;

const { settleRefusedPhoneWork } = await import('@/lib/field-sync/refusal-actions');

signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['employee, own organization', () => settleRefusedPhoneWork(ownRefusal)],
    ['employee, foreign organization', () => settleRefusedPhoneWork(foreignRefusal)],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

signInAs(world, null);
await assertRefused(
  world,
  [['a former member', () => settleRefusedPhoneWork(ownRefusal)]],
  { success: false, error: 'no_active_org' },
  'none',
);

for (const role of ['buero', 'admin'] as const) {
  signInAs(world, role);
  world.memberships = [{ orgId: ORGANIZATION_A, role, accessState: 'suspended' }];
  await assertRefused(
    world,
    [[`${role} without access`, () => settleRefusedPhoneWork(ownRefusal)]],
    { success: false, error: 'no_active_org' },
    'none',
  );

  signInAs(world, role);
  await assertRefused(
    world,
    [[`${role}, malformed id`, () => settleRefusedPhoneWork("' or true --")]],
    { success: false, error: 'invalid_input' },
    'none',
  );
  await assertRefused(
    world,
    [[`${role}, foreign organization`, () => settleRefusedPhoneWork(foreignRefusal)]],
    { success: false, error: 'not_found' },
    'one-call',
  );
}

world.rpc = () => ({ data: null, error: { code: '08006', message: 'connection failure' } });
await assertRefused(
  world,
  [['a write that did not complete', () => settleRefusedPhoneWork(ownRefusal)]],
  { success: false, error: 'settle_failed' },
  'one-call',
);
world.rpc = settle;

for (const [role, refusalId] of [
  ['buero', ownRefusal],
  ['admin', otherOwnRefusal],
] as const) {
  signInAs(world, role);
  assert.deepEqual(await settleRefusedPhoneWork(refusalId), { success: true });
  assert.deepEqual(
    await settleRefusedPhoneWork(refusalId),
    { success: true },
    `${role}: a second press succeeds`,
  );
  const record = tableRows(world, 'field_sync_refusals').find((row) => row.id === refusalId);
  assert.equal(record?.settled_by, CALLER_ID, `${role}: the record names who settled it`);
}

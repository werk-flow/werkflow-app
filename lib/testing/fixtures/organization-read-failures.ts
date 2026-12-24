// The organization, member, invite, responsibility, customer and equipment
// actions over a database whose read fails for a moment: the answer refuses as
// a load failure with a logged code, never as „nicht gefunden“ or „kein
// Mitglied“, which only a missing row answers. A caller without access hears
// the same whether or not the row exists.
import assert from 'node:assert/strict';
import { ROW_PAGE_SIZE } from '@/lib/supabase/query-batches';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs, tableRows } from './action-boundary-world';

const presentId = '89000000-0000-4000-8000-000000000001';
const missingId = '89000000-0000-4000-8000-000000000002';
const memberId = '89000000-0000-4000-8000-000000000003';
const inOrganization = { id: presentId, organization_id: ORGANIZATION_A };

const world = installActionWorld({
  organizations: [
    { id: ORGANIZATION_A, name: 'Musterbetrieb', unique_code: 'ABCDEF', admin_id: CALLER_ID },
    // One page of the owner's other organizations and one more, whose name is on the second page.
    ...Array.from({ length: ROW_PAGE_SIZE + 1 }, (_, index) => ({
      id: `90000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      name: `Betrieb ${index}`,
      unique_code: `N${index}`,
      admin_id: CALLER_ID,
    })),
  ],
  organization_members: [
    { organization_id: ORGANIZATION_A, user_id: CALLER_ID, role: 'admin' },
    { organization_id: ORGANIZATION_A, user_id: memberId, role: 'employee' },
  ],
  organization_closure_days: [{ ...inOrganization, closure_date: '2099-12-24' }],
  organization_invites: [{ ...inOrganization, status: 'pending', email: 'neu@example.test' }],
  clients: [{ ...inOrganization, name: 'Familie Berger' }],
  client_sites: [{ ...inOrganization, client_id: presentId }],
  client_contacts: [{ ...inOrganization, client_id: presentId }],
  projects: [
    { ...inOrganization, name: 'Badsanierung', client_id: presentId, site_id: null, contact_id: null },
  ],
  documents: [
    { ...inOrganization, current_version_number: 2, storage_path: 'aktuell.pdf', deleted_at: null },
  ],
  document_versions: [
    { organization_id: ORGANIZATION_A, document_id: presentId, version_number: 1, storage_path: 'alt.pdf' },
  ],
});
const { deleteClient } = await import('@/lib/clients/actions');
const { linkInstalledEquipmentSource } = await import('@/lib/installed-equipment/actions');
const { sendOrgInvite } = await import('@/lib/invites/actions');
const { cancelInvite } = await import('@/lib/invites/cancel-action');
const { deleteInvite } = await import('@/lib/invites/delete-action');
const { removeMember, updateMemberRole } = await import('@/lib/members/actions');
const { removeClosureDay, setHolidayRegion } = await import('@/lib/org/calendar-actions');
const { deleteOrganization } = await import('@/lib/org/delete-action');
const { updateOrganizationSettings } = await import('@/lib/org/settings-actions');
const { updateProject } = await import('@/lib/projects/actions');
const { previewResponsibilityConfiguration } = await import('@/lib/responsibilities/actions');

const linkDocument = (targetId: string, documentVersionNumber: number) =>
  linkInstalledEquipmentSource({
    equipmentId: presentId,
    expectedVersion: 1,
    targetType: 'document',
    targetId,
    documentVersionNumber,
    reason: 'Herkunft belegt',
    idempotencyKey: missingId,
  });

const logged: unknown[][] = [];
console.error = (...line: unknown[]) => {
  logged.push(line);
};
/** Runs the call while the table's reads fail, from its `from`th read on. */
async function whileFailing<Answer>(
  table: string,
  from: number,
  call: () => Promise<Answer>,
): Promise<Answer> {
  let reads = 0;
  const failing = new Set<string>();
  failing.has = (name) => name === table && (reads += 1) >= from;
  world.failingTables = failing;
  try {
    return await call();
  } finally {
    world.failingTables = new Set();
  }
}
async function whileEmpty<Answer>(table: string, call: () => Promise<Answer>): Promise<Answer> {
  const rows = tableRows(world, table);
  world.tables[table] = [];
  try {
    return await call();
  } finally {
    world.tables[table] = rows;
  }
}
const stored = () => JSON.stringify(world.tables);
const initial = stored();

/** Reads of the caller's own organization or membership: no id names the row. */
const ownReads = [
  {
    name: 'updateOrganizationSettings',
    table: 'organizations',
    call: () => updateOrganizationSettings({ name: 'Neuer Name', uniqueCode: 'MNPQRS' }),
    absent: 'org_not_found',
  },
  {
    name: 'deleteOrganization',
    table: 'organizations',
    call: () => deleteOrganization('Musterbetrieb'),
    absent: 'org_not_found',
  },
  {
    name: 'setHolidayRegion',
    table: 'organizations',
    call: () => setHolidayRegion(null),
    absent: 'org_not_found',
  },
  {
    name: 'previewResponsibilityConfiguration',
    table: 'organizations',
    call: () =>
      previewResponsibilityConfiguration({
        responsibility: 'time_approval',
        mode: 'selected',
        employeeRecordIds: [presentId],
      }),
    absent: 'organization_not_found',
  },
  {
    name: 'sendOrgInvite',
    table: 'organizations',
    call: () => sendOrgInvite('neu@example.test'),
    absent: 'org_not_found',
    // `load_failed` tells the inviter that the email address could not be checked.
    failed: 'insert_failed',
  },
  {
    name: 'updateMemberRole: caller',
    table: 'organization_members',
    call: () => updateMemberRole(memberId, 'buero'),
    absent: 'not_a_member',
  },
  {
    name: 'removeMember: caller',
    table: 'organization_members',
    call: () => removeMember(memberId),
    absent: 'not_a_member',
  },
];
/** Reads of the record an id names; `from` skips the table's earlier reads. */
const recordReads = [
  {
    name: 'updateMemberRole: member',
    table: 'organization_members',
    from: 2,
    call: (id: string) => updateMemberRole(id, 'buero'),
    present: memberId,
    absent: 'member_not_found',
  },
  {
    name: 'removeMember: member',
    table: 'organization_members',
    from: 2,
    call: removeMember,
    present: memberId,
    absent: 'member_not_found',
  },
  {
    name: 'removeClosureDay',
    table: 'organization_closure_days',
    call: removeClosureDay,
    absent: 'closure_day_not_found',
  },
  { name: 'cancelInvite', table: 'organization_invites', call: cancelInvite, absent: 'invite_not_found' },
  { name: 'deleteInvite', table: 'organization_invites', call: deleteInvite, absent: 'invite_not_found' },
  { name: 'deleteClient', table: 'clients', call: deleteClient, absent: 'client_not_found' },
  {
    name: 'updateProject: site',
    table: 'client_sites',
    call: (siteId: string) => updateProject(presentId, { siteId }),
    absent: 'site_not_found',
  },
  {
    name: 'updateProject: contact',
    table: 'client_contacts',
    call: (contactId: string) => updateProject(presentId, { contactId }),
    absent: 'contact_not_found',
  },
  {
    name: 'linkInstalledEquipmentSource: document',
    table: 'documents',
    call: (targetId: string) => linkDocument(targetId, 2),
    absent: 'installed_equipment_source_target_invalid',
  },
];

signInAs(world, 'admin');
async function assertLoadFailure(name: string, failed: string, answer: () => Promise<object>): Promise<void> {
  logged.length = 0;
  assert.deepEqual(await answer(), { success: false, error: failed }, `${name}: a failed read`);
  assert.ok(JSON.stringify(logged).includes('08006'), `${name}: the failed read is logged with its code`);
  logged.length = 0;
}
for (const { name, table, call, absent, failed = 'load_failed' } of ownReads) {
  await assertLoadFailure(name, failed, () => whileFailing(table, 1, call));
  assert.deepEqual(
    await whileEmpty(table, call),
    { success: false, error: absent },
    `${name}: a missing row`,
  );
  assert.equal(logged.length, 0, `${name}: a missing row is no failed read`);
}
for (const { name, table, from = 1, call, present = presentId, absent } of recordReads) {
  await assertLoadFailure(name, 'load_failed', () => whileFailing(table, from, () => call(present)));
  assert.deepEqual(await call(missingId), { success: false, error: absent }, `${name}: a missing record`);
  assert.equal(logged.length, 0, `${name}: a missing record is no failed read`);
}
// An older document version is a read of its own.
await assertLoadFailure('linkInstalledEquipmentSource: version', 'load_failed', () =>
  whileFailing('document_versions', 1, () => linkDocument(presentId, 1)),
);
assert.deepEqual(await linkDocument(presentId, 7), {
  success: false,
  error: 'installed_equipment_document_version_invalid',
});

// The owner's other organizations are read completely, so a taken name past the first page still refuses.
const takeName = (name: string) => updateOrganizationSettings({ name, uniqueCode: 'ABCDEF' });
assert.deepEqual(await takeName(`Betrieb ${ROW_PAGE_SIZE}`), { success: false, error: 'name_taken' });
for (const [page, read] of [
  ['first', 2],
  ['second', 3],
] as const) {
  await assertLoadFailure(`updateOrganizationSettings: ${page} page of names`, 'update_failed', () =>
    whileFailing('organizations', read, () => takeName('Neuer Name')),
  );
}

// Only the owner reaches a read of the organization: anyone else is refused before it.
for (const role of ['employee', 'buero'] as const) {
  signInAs(world, role);
  for (const { name, table, call } of ownReads.slice(0, 4)) {
    const refused = { success: false, error: 'not_authorized' };
    assert.deepEqual(await call(), refused, `${name}: ${role}`);
    assert.deepEqual(await whileEmpty(table, call), refused, `${name}: ${role}, a missing row`);
    assert.deepEqual(await whileFailing(table, 1, call), refused, `${name}: ${role}, a failed read`);
  }
}

// A field worker is refused alike for a present, a missing and an unreadable record.
signInAs(world, 'employee');
for (const member of tableRows(world, 'organization_members')) member.role = 'employee';
for (const { name, table, from = 1, call, present = presentId } of recordReads) {
  const refusal = await call(present);
  assert.ok('error' in refusal && /not_authorized$/.test(String(refusal.error)), `${name}: refused`);
  assert.deepEqual(await call(missingId), refusal, `${name}: a missing record answers like a refused one`);
  assert.deepEqual(
    await whileFailing(table, from, () => call(present)),
    refusal,
    `${name}: a failed read answers like a refused one`,
  );
}
for (const member of tableRows(world, 'organization_members')) {
  if (member.user_id === CALLER_ID) member.role = 'admin';
}
assert.equal(stored(), initial, 'a refused or failed call changes nothing');
assert.equal(world.rpcCalls.length, 0, 'a refused or failed call reaches no write function');

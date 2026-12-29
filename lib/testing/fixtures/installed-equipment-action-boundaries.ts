// Actual installed-equipment actions over the in-memory database: a field
// worker, assigned or not, is refused every register read and write (the
// replacement with its plan and component choices and the predecessor history
// included) before any database access and sees a job's equipment only on an
// own assigned job; equipment, sites, documents and jobs of another
// organization are unreachable.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import type { EquipmentFormInput } from '@/lib/installed-equipment/types';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const ownClientId = '84000000-0000-4000-8000-000000000001';
const foreignClientId = '84000000-0000-4000-8000-000000000002';
const foreignSiteId = '84000000-0000-4000-8000-000000000003';
const foreignEquipmentId = '84000000-0000-4000-8000-000000000004';
const foreignJobId = '84000000-0000-4000-8000-000000000005';
const ownJobId = '84000000-0000-4000-8000-000000000006';
const foreignDocumentId = '84000000-0000-4000-8000-000000000007';
const foreignEventId = '84000000-0000-4000-8000-000000000008';
const newEquipmentId = '84000000-0000-4000-8000-000000000009';
const idempotencyKey = '84000000-0000-4000-8000-00000000000a';
const foreignPlanId = '84000000-0000-4000-8000-00000000000b';
const foreignComponentId = '84000000-0000-4000-8000-00000000000c';

const world = installActionWorld({
  jobs: [
    { id: ownJobId, organization_id: ORGANIZATION_A },
    { id: foreignJobId, organization_id: ORGANIZATION_B },
  ],
  job_assignments: [],
  installed_equipment: [
    {
      id: foreignEquipmentId,
      organization_id: ORGANIZATION_B,
      client_id: foreignClientId,
      equipment_number: 'ANL-0001',
      voided_at: null,
    },
  ],
  installed_equipment_work_links: [
    {
      id: idempotencyKey,
      organization_id: ORGANIZATION_B,
      job_id: foreignJobId,
      equipment_id: foreignEquipmentId,
    },
  ],
  documents: [{ id: foreignDocumentId, organization_id: ORGANIZATION_B, deleted_at: null }],
});
const {
  getInstalledEquipmentDetailByNumber,
  getEquipmentPredecessorHistory,
  getReplacementRenewalDate,
  getInstalledEquipmentForClient,
  getAssignedEquipmentForJob,
  createInstalledEquipment,
  updateInstalledEquipment,
  transitionInstalledEquipment,
  setInstalledEquipmentArchived,
  replaceInstalledEquipment,
  correctInstalledEquipmentTerminalAction,
  setInstalledEquipmentWorkLink,
  linkInstalledEquipmentSource,
} = await import('@/lib/installed-equipment/actions');

const form = {
  clientId: ownClientId,
  siteId: foreignSiteId,
  name: 'Wärmepumpe Wohnhaus',
  category: 'heat_generation',
  subtype: 'heat_pump',
  state: 'unknown',
  sourceNumber: 'ANL-ALT-1',
  identifiers: [],
} satisfies EquipmentFormInput;
const change = { expectedVersion: 1, reason: 'Angaben berichtigt', idempotencyKey };
const effectiveAt = '2026-10-01T08:00:00+02:00';
const writes = [
  [
    'createInstalledEquipment',
    () => createInstalledEquipment({ ...form, equipmentId: newEquipmentId, idempotencyKey }),
  ],
  [
    'updateInstalledEquipment',
    () => updateInstalledEquipment({ ...form, ...change, equipmentId: foreignEquipmentId }),
  ],
  [
    'transitionInstalledEquipment',
    () =>
      transitionInstalledEquipment({
        ...change,
        equipmentId: foreignEquipmentId,
        toState: 'active',
        effectiveAt,
      }),
  ],
  [
    'setInstalledEquipmentArchived',
    () => setInstalledEquipmentArchived({ ...change, equipmentId: foreignEquipmentId, archived: true }),
  ],
  [
    'replaceInstalledEquipment',
    () =>
      replaceInstalledEquipment({
        ...form,
        ...change,
        predecessorId: foreignEquipmentId,
        successorId: newEquipmentId,
        effectiveAt,
        carryOver: {
          plans: [{ planId: foreignPlanId, expectedVersion: 1, action: 'end' }],
          components: [{ equipmentId: foreignComponentId, carry: true }],
        },
      }),
  ],
  [
    'correctInstalledEquipmentTerminalAction',
    () =>
      correctInstalledEquipmentTerminalAction({
        ...change,
        equipmentId: foreignEquipmentId,
        correctsEventId: foreignEventId,
        effectiveAt,
      }),
  ],
  [
    'setInstalledEquipmentWorkLink',
    () =>
      setInstalledEquipmentWorkLink({
        ...change,
        equipmentId: foreignEquipmentId,
        jobId: ownJobId,
        linked: true,
      }),
  ],
  [
    'linkInstalledEquipmentSource',
    () =>
      linkInstalledEquipmentSource({
        ...change,
        equipmentId: foreignEquipmentId,
        targetType: 'job',
        targetId: ownJobId,
      }),
  ],
] as const;
const renewalRead = [
  'getReplacementRenewalDate',
  () =>
    getReplacementRenewalDate({
      predecessorId: foreignEquipmentId,
      planId: foreignPlanId,
      replacementKey: idempotencyKey,
    }),
] as const;
const registerReads = [
  renewalRead,
  ['getInstalledEquipmentDetailByNumber', () => getInstalledEquipmentDetailByNumber('ANL-0001')],
  [
    'getEquipmentPredecessorHistory',
    () => getEquipmentPredecessorHistory({ equipmentId: foreignEquipmentId, offset: 0 }),
  ],
  ['getInstalledEquipmentForClient', () => getInstalledEquipmentForClient(foreignClientId)],
] as const;

// Field workers are refused the register before the service-role client
// exists, also when assigned to the job the equipment serves.
signInAs(world, 'employee');
await assertRefused(
  world,
  [...registerReads, ...writes],
  { success: false, error: 'not_authorized' },
  'none',
);
world.tables.job_assignments?.push({ id: newEquipmentId, job_id: ownJobId, user_id: CALLER_ID });
await assertRefused(
  world,
  [...registerReads, ...writes],
  { success: false, error: 'not_authorized' },
  'none',
);

// A field worker reads a job's equipment only on an own assigned job, and a
// foreign job is refused like an unassigned one.
await assertRefused(
  world,
  [
    ['getAssignedEquipmentForJob', () => getAssignedEquipmentForJob(foreignJobId)],
    ['getAssignedEquipmentForJob', () => getAssignedEquipmentForJob(ownJobId)],
  ],
  { success: false, error: 'not_authorized' },
  'reads',
);

// Büro finds no equipment number, customer list or job of another organization.
signInAs(world, 'buero');
await assertRefused(
  world,
  [...registerReads.slice(0, 3)],
  { success: false, error: 'installed_equipment_not_found' },
  'reads',
);
assert.deepEqual(await getInstalledEquipmentForClient(foreignClientId), { success: true, equipment: [] });
await assertRefused(
  world,
  [['getAssignedEquipmentForJob', () => getAssignedEquipmentForJob(foreignJobId)]],
  { success: false, error: 'not_authorized' },
  'reads',
);
// A foreign document is no source, refused before the write function.
await assertRefused(
  world,
  [
    [
      'linkInstalledEquipmentSource',
      () =>
        linkInstalledEquipmentSource({
          ...change,
          equipmentId: foreignEquipmentId,
          targetType: 'document',
          targetId: foreignDocumentId,
          documentVersionNumber: 1,
        }),
    ],
  ],
  { success: false, error: 'installed_equipment_source_target_invalid' },
  'reads',
);

// The write functions refuse foreign equipment and sites under their lock
// because the action passes the caller's organization; one call each.
refuseForeignIds(
  world,
  new Map([
    [foreignEquipmentId, 'installed_equipment_not_found'],
    [foreignSiteId, 'installed_equipment_site_invalid'],
  ]),
);
await assertRefused(
  world,
  [writes[0]],
  { success: false, error: 'installed_equipment_site_invalid' },
  'one-call',
);
for (const write of writes.slice(1)) {
  await assertRefused(world, [write], { success: false, error: 'installed_equipment_not_found' }, 'one-call');
  assert.equal(
    world.rpcCalls[0]?.args.p_organization_id,
    ORGANIZATION_A,
    `${write[0]}: not the caller's organization`,
  );
}

// A site's designated contact can serve that site or the whole client.
// A different primary contact at the client never substitutes for it.
const client = { organization_id: ORGANIZATION_A, client_id: ownClientId };
const site = {
  ...client,
  id: 'site',
  name: 'Werk',
  street: 'Testweg 1',
  city: 'Kassel',
  primary_contact_id: 'chosen',
};
const primary = {
  ...client,
  id: site.primary_contact_id,
  site_id: site.id,
  is_active: true,
  name: 'Kim Beispiel',
  phone: '030 5550100',
};
const number = 'ANL-0002';
world.rpc = () => ({ data: [], error: null });
world.tables.clients = [{ organization_id: ORGANIZATION_A, id: ownClientId, name: 'Testbetrieb' }];
world.tables.client_sites = [site];
world.tables.installed_equipment?.push({
  ...client,
  id: newEquipmentId,
  equipment_number: number,
  site_id: site.id,
  predecessor_equipment_id: null,
});

async function readPrimary(
  overrides: Partial<Omit<typeof primary, 'site_id'>> & { site_id?: string | null },
) {
  world.tables.client_contacts = [
    { ...primary, id: 'fallback', phone: '99999', is_primary: true },
    { ...primary, ...overrides },
  ];
  const result = await getInstalledEquipmentDetailByNumber(number);
  assert.ok(result.success, JSON.stringify(result));
  return result.equipment;
}

signInAs(world, 'employee');
assert.deepEqual(await getInstalledEquipmentDetailByNumber(number), {
  success: false,
  error: 'not_authorized',
});
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  assert.deepEqual(await getInstalledEquipmentDetailByNumber('ANL-0001'), {
    success: false,
    error: 'installed_equipment_not_found',
  });
  const item = await readPrimary({});
  assert.equal(item.contactPhone, primary.phone, role);
  assert.equal(item.contactName, primary.name, role);
  assert.equal(item.routeAddress, 'Testweg 1, Kassel', role);
  assert.equal((await readPrimary({ site_id: null })).contactPhone, primary.phone);
  for (const mismatch of [
    { organization_id: ORGANIZATION_B },
    { client_id: foreignClientId },
    { site_id: foreignSiteId },
    { is_active: false },
    { phone: ' ' },
    { id: 'other' },
  ]) {
    const { contactPhone, contactName } = await readPrimary(mismatch);
    assert.deepEqual([contactPhone, contactName], [null, null], JSON.stringify(mismatch));
  }
}
world.tables.client_sites = [{ ...site, street: ' ' }];
assert.equal((await readPrimary({})).routeAddress, null);
world.tables.client_sites = [{ ...site, primary_contact_id: null }];
assert.equal((await readPrimary({})).contactPhone, null);
world.tables.client_sites = [{ ...site, client_id: foreignClientId }];
assert.deepEqual(await getInstalledEquipmentDetailByNumber(number), {
  success: false,
  error: 'installed_equipment_load_failed',
});

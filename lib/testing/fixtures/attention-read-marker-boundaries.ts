// The actual markAttentionNotificationRead over the in-memory database: a
// notice of another organization is not found, a notice meant for another
// person is refused, and neither reaches the function that stores the marker.
// The same kinds of notice that do concern the caller reach it once, so each
// refusal comes from its source. supabase/tests/attention_read_writes.sql
// proves the function's own checks.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';

const id = (suffix: string) => `92000000-0000-4000-8000-0000000000${suffix}`;
const ownRecordId = id('01');
const colleagueRecordId = id('02');
const foreignRecordId = id('03');
/** One notice source of each owner; the suffix keeps the ids of the three tables apart. */
const sources = (suffix: string) => ({
  own: id(`${suffix}1`),
  colleague: id(`${suffix}2`),
  foreign: id(`${suffix}3`),
});
const vacations = sources('1');
const sickness = sources('2');
const certifications = sources('3');
const rowsOf = ({ own, colleague, foreign }: ReturnType<typeof sources>) => [
  { id: own, organization_id: ORGANIZATION_A, employee_record_id: ownRecordId },
  { id: colleague, organization_id: ORGANIZATION_A, employee_record_id: colleagueRecordId },
  { id: foreign, organization_id: ORGANIZATION_B, employee_record_id: foreignRecordId },
];

const world = installActionWorld({
  employee_records: [
    { id: ownRecordId, organization_id: ORGANIZATION_A, user_id: CALLER_ID },
    { id: colleagueRecordId, organization_id: ORGANIZATION_A, user_id: id('04') },
    // The caller also has a record in the other organization, which is not the active one.
    { id: foreignRecordId, organization_id: ORGANIZATION_B, user_id: CALLER_ID },
  ],
  vacation_requests: rowsOf(vacations),
  sickness_reports: rowsOf(sickness),
  employee_capabilities: rowsOf(certifications).map((row) => ({ ...row, capability_kind: 'certification' })),
});
const { markAttentionNotificationRead } = await import('@/lib/attention/actions');

type SourceType = Parameters<typeof markAttentionNotificationRead>[0]['sourceType'];
const mark = (sourceType: SourceType, sourceId: string) =>
  [sourceType, () => markAttentionNotificationRead({ sourceType, sourceId, stateVersion: 'v1' })] as const;

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  await assertRefused(
    world,
    [
      mark('vacation_decision', vacations.foreign),
      mark('sickness_report', sickness.foreign),
      mark('employee_certification_expiry', certifications.foreign),
    ],
    { success: false, error: 'request_not_found' },
    'reads',
  );
  // A decision is for the person it concerns, also when the office decided it.
  await assertRefused(
    world,
    [mark('vacation_decision', vacations.colleague)],
    { success: false, error: 'not_authorized' },
    'reads',
  );
}

signInAs(world, 'employee');
await assertRefused(
  world,
  [mark('vacation_decision', vacations.foreign), mark('sickness_report', sickness.foreign)],
  { success: false, error: 'request_not_found' },
  'reads',
);
// Certification notices go to the office alone, also those about the caller.
await assertRefused(
  world,
  [
    mark('vacation_decision', vacations.colleague),
    mark('sickness_report', sickness.colleague),
    mark('employee_certification_expiry', certifications.own),
  ],
  { success: false, error: 'not_authorized' },
  'reads',
);

for (const [role, sourceType, sourceId] of [
  ['employee', 'vacation_decision', vacations.own],
  ['employee', 'sickness_report', sickness.own],
  ['buero', 'sickness_report', sickness.colleague],
  ['buero', 'employee_certification_expiry', certifications.colleague],
] as const) {
  signInAs(world, role);
  world.rpcCalls.length = 0;
  const [, call] = mark(sourceType, sourceId);
  assert.deepEqual(await call(), { success: true }, `${role}: ${sourceType}`);
  assert.deepEqual(world.rpcCalls, [
    {
      name: 'mark_attention_notifications_read',
      args: {
        p_actor_id: CALLER_ID,
        p_organization_id: ORGANIZATION_A,
        p_markers: [{ source_type: sourceType, source_id: sourceId, state_version: 'v1' }],
        p_via: null,
      },
    },
  ]);
}

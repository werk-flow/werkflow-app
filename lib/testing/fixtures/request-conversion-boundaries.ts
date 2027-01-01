// The actual conversions of a request over the in-memory database: the first
// one sends its content with the attempt key, a repeat sends the same content
// without new work, and the refusal of a changed one reaches the caller.
import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs, tableRows } from './action-boundary-world';

const openRequestId = '60000000-0000-4000-8000-000000000001';
const racedConversionId = '60000000-0000-4000-8000-000000000008';
const clientId = '70000000-0000-4000-8000-000000000001';
const requestRow = (id: string): Record<string, unknown> => ({
  id,
  organization_id: ORGANIZATION_A,
  status: 'offen',
  client_id: null,
  converted_job_id: null,
  converted_project_id: null,
});
const openRequest = requestRow(openRequestId);

const world = installActionWorld({
  client_requests: [openRequest, requestRow(racedConversionId)],
  clients: [{ id: clientId, organization_id: ORGANIZATION_A, name: 'Bestandskunde' }],
  projects: [],
  jobs: [],
});
const actions = await import('@/lib/requests/actions');
signInAs(world, 'buero');

// A conversion is one call of convert_client_request_to_project_once with
// server-resolved values and what the form sent; the SQL tests prove its claim
// (supabase/tests/request_retry_results.sql). A request already converted
// sends the same content without new work, and the function decides whether it
// is a repeat of the first conversion.
const convertedProjectId = '90000000-0000-4000-8000-0000000000c1';
const conversionKey = '61000000-0000-4000-8000-000000000003';
world.rpc = ({ name, args }) => {
  if (name !== 'convert_client_request_to_project_once')
    return { data: null, error: { message: 'unexpected call' } };
  Object.assign(openRequest, {
    status: 'umgewandelt',
    converted_project_id: convertedProjectId,
    converted_by: args.p_actor_id,
  });
  return { data: { id: convertedProjectId, project_number: 'P-2026-001' }, error: null };
};
const conversion = { name: ' Heizungstausch ', clientId: clientId, projectNumber: 'P-2026-001' };
const conversionAttempt = {
  p_organization_id: ORGANIZATION_A,
  p_actor_id: CALLER_ID,
  p_request_id: openRequestId,
  p_attempt_key: conversionKey,
  p_sent: conversion,
};
const converted = await actions.convertRequestToProject(openRequestId, conversion, conversionKey);
assert.deepEqual(converted, {
  success: true,
  target: 'project',
  projectId: convertedProjectId,
  projectNumber: 'P-2026-001',
});
assert.deepEqual(world.rpcCalls, [
  {
    name: 'convert_client_request_to_project_once',
    args: {
      ...conversionAttempt,
      p_project: {
        name: 'Heizungstausch',
        description: null,
        client_id: clientId,
        site_id: null,
        contact_id: null,
        project_number: 'P-2026-001',
        planned_start_date: null,
        planned_end_date: null,
      },
      p_template_version_id: null,
    },
  },
]);
// The page waits for the render each conversion brings, also when a retry only repeats the answer.
assert.equal(world.revalidations.length, 1);
world.revalidations.length = 0;
world.rpcCalls.length = 0;
assert.deepEqual(await actions.convertRequestToProject(openRequestId, conversion, conversionKey), converted);
assert.deepEqual(world.rpcCalls, [
  { name: 'convert_client_request_to_project_once', args: conversionAttempt },
]);
assert.deepEqual(world.revalidations, [`/anfragen/${openRequestId}`]);
world.revalidations.length = 0;
world.rpcCalls.length = 0;

// A job's repeat leaves out the approvals: they answer the assessment, which the next press makes anew.
const jobConversion = { title: 'Heizungstausch', clientId: clientId };
world.rpc = () => ({ data: { id: 'converted-job', job_number: 'A-2026-001' }, error: null });
assert.deepEqual(
  await actions.convertRequestToJob(
    openRequestId,
    {
      ...jobConversion,
      assignmentApproval: { fingerprint: 'assignment', reason: 'Begleitet' },
      planningApproval: { fingerprint: 'f'.repeat(64), reason: 'Mit dem Kunden abgestimmt' },
    },
    conversionKey,
  ),
  { success: true, target: 'job', jobId: 'converted-job', jobNumber: 'A-2026-001' },
);
assert.deepEqual(world.rpcCalls, [
  {
    name: 'convert_client_request_to_job_once',
    args: { ...conversionAttempt, p_sent: jobConversion },
  },
]);
world.revalidations.length = 0;
for (const [message, error] of [
  ['already_converted', 'already_converted'],
  ['attempt_changed', 'attempt_changed'],
  ['request_not_found', 'request_not_found'],
  ['not_authorized', 'not_authorized'],
  ['connection failure', 'load_failed'],
] as const) {
  world.rpc = () => ({ data: null, error: { message } });
  for (const refused of [
    actions.convertRequestToProject(openRequestId, conversion, conversionKey),
    actions.convertRequestToJob(openRequestId, jobConversion, conversionKey),
  ])
    assert.deepEqual(await refused, { success: false, error });
}
// A conversion without a key repeats none, so nothing is asked.
world.rpcCalls.length = 0;
for (const refused of [
  actions.convertRequestToProject(openRequestId, conversion),
  actions.convertRequestToJob(openRequestId, jobConversion),
])
  assert.deepEqual(await refused, { success: false, error: 'already_converted' });
assert.deepEqual([world.rpcCalls, world.revalidations], [[], []]);
assert.deepEqual(
  await actions.updateClientRequest(openRequestId, {
    summary: 'Geändert',
    expected: { summary: 'Heizung fällt aus' },
  }),
  {
    success: false,
    error: 'request_not_editable',
  },
);
// A conversion that lost the race under the lock, or a refused work step,
// keeps its code; any other failure is create_failed.
for (const refusal of [
  'already_converted',
  'attempt_changed',
  'not_authorized',
  'project_number_taken',
  'work_template_version_unavailable',
]) {
  world.rpc = () => ({ data: null, error: { message: refusal } });
  assert.deepEqual(
    await actions.convertRequestToProject(racedConversionId, {
      name: 'Projekt',
      clientId,
      projectNumber: 'P-2026-003',
    }),
    { success: false, error: refusal },
  );
}
world.rpc = () => ({ data: null, error: { message: 'history refused' } });
assert.deepEqual(
  await actions.convertRequestToProject(racedConversionId, {
    name: 'Projekt',
    clientId,
    projectNumber: 'P-2026-003',
  }),
  { success: false, error: 'create_failed' },
);
assert.equal(tableRows(world, 'projects').length, 0);

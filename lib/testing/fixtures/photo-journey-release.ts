// The real creation action and release gate, with Auth, the creation RPC and the database in memory.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  tableRows,
} from './action-boundary-world';
import { runActorEmail, runMemberEmail, runOrganizationName } from '../staging/runs';
import { STAGING_ORIGIN } from '../staging/boundary';

const staging = {
  VERCEL: '1',
  VERCEL_ENV: 'preview',
  VERCEL_GIT_COMMIT_REF: 'main',
  NEXT_PUBLIC_SITE_URL: STAGING_ORIGIN,
  NEXT_PUBLIC_SUPABASE_URL: 'https://mbkkzuqjbdvzelqvuzcn.supabase.co',
};
const run = '20261125-1500-a1b2c3';
const other = '20261125-1500-d4e5f6';
const name = runOrganizationName(run);
const markers = {
  werkflow_agent_run: run,
  werkflow_agent_journey: 'photo-link',
  werkflow_agent_issuance: 'ab'.repeat(24),
};
const admin = {
  id: CALLER_ID,
  email: runActorEmail(run),
  email_confirmed_at: '2026-11-25T15:00:00Z',
  app_metadata: markers,
};
const member = { user_id: CALLER_ID, role: 'admin' };
let refuseInsert = false;
const world = installActionWorld(
  {},
  {
    automation_releases: () => {
      if (refuseInsert) throw new Error('insert unavailable');
      return {};
    },
  },
);
let caller: unknown;
let current: unknown;
let cookie: string | undefined;
let signals = 0;
const logged: unknown[] = [];
mock.module('@/lib/logging', () => ({ logError: (...args: unknown[]) => logged.push(args) }));
const cached = await import('@/lib/data/cached');
mock.module('@/lib/data/cached', () => ({
  ...cached,
  getAuthenticatedUser: async () => caller,
  getUserWithMemberships: async () => current && { user: current, memberships: null },
}));
mock.module('@/lib/org/generate-code', () => ({ generateUniqueOrgCode: async () => 'ABCDEF' }));
const afterAnswer: Array<() => Promise<void>> = [];
mock.module('next/server', () => ({
  after: (task: () => Promise<void>) => afterAnswer.push(task),
}));
mock.module('@/lib/werkflow-billing/waiting-signals', () => ({
  runSignalsWaitingForOrganization: async () => {
    signals++;
  },
}));
mock.module('next/headers', () => ({
  cookies: async () => ({
    get: () => ({ value: ORGANIZATION_B }),
    set: (_key: string, value: string) => {
      cookie = value;
    },
  }),
}));
const { createOrganization } = await import('@/lib/org/actions');
const { isAutomationReleasedFor } = await import('@/lib/photo-cases/release-gate');

type Scenario = {
  environment?: Record<string, string>;
  user?: unknown;
  rechecked?: unknown;
  input?: string;
  membership?: typeof world.memberships;
  organization?: Record<string, unknown>;
  returnedId?: string;
  creationFailed?: boolean;
  readFailed?: boolean;
  insertFailed?: boolean;
  existing?: boolean;
};

async function check(reason: string, scenario: Scenario, released = false) {
  Object.assign(process.env, staging, scenario.environment);
  caller = 'user' in scenario ? scenario.user : admin;
  current = 'rechecked' in scenario ? scenario.rechecked : caller;
  signals = 0;
  refuseInsert = scenario.insertFailed === true;
  logged.length = 0;
  cookie = undefined;
  world.failingTables.clear();
  world.tables = {
    organizations: [
      { id: ORGANIZATION_B, name: 'Other company', admin_id: scenario.existing ? CALLER_ID : ORGANIZATION_B },
    ],
    automation_releases: [],
  };
  world.memberships = scenario.membership ?? [{ orgId: ORGANIZATION_A, role: 'admin', name }];
  const returnedId = scenario.returnedId ?? ORGANIZATION_A;
  world.rpc = ({ name: rpc, args }) => {
    assert.equal(rpc, 'create_organization_from_subscription');
    assert.equal(args.p_admin_id, CALLER_ID);
    if (scenario.creationFailed) return { data: ORGANIZATION_A, error: { message: 'subscription_required' } };
    tableRows(world, 'organizations').push({
      id: ORGANIZATION_A,
      name: args.p_name,
      admin_id: args.p_admin_id,
      unique_code: args.p_unique_code,
      organization_members: [member],
      ...scenario.organization,
    });
    if (scenario.readFailed) world.failingTables.add('organizations');
    return { data: returnedId, error: null };
  };

  const result = await createOrganization(scenario.input ?? name);
  assert.deepEqual(tableRows(world, 'automation_releases'), [], 'signup must finish before test setup');
  await Promise.all(afterAnswer.splice(0).map((task) => task()));
  if (!caller || scenario.creationFailed) {
    assert.deepEqual(
      result,
      { success: false, error: caller ? 'subscription_required' : 'not_authenticated' },
      reason,
    );
    assert.equal(cookie, undefined, reason);
    assert.equal(signals, 0, reason);
  } else {
    assert.deepEqual(result, { success: true, organizationId: returnedId }, reason);
    assert.equal(cookie, returnedId, reason);
    assert.equal(signals, 1, reason);
  }
  assert.deepEqual(
    tableRows(world, 'automation_releases').map((row) => row.organization_id),
    released ? [ORGANIZATION_A] : [],
    reason,
  );
  assert.equal(await isAutomationReleasedFor(ORGANIZATION_A), released, reason);
  assert.equal(await isAutomationReleasedFor(ORGANIZATION_B), false, reason);
  if (scenario.readFailed || scenario.insertFailed) assert.equal(logged.length, 1, reason);
  assert.ok(!JSON.stringify(logged).includes(markers.werkflow_agent_issuance), 'logged the private issuance');
}

await check('a verified photo run gets its release after onboarding answers', {}, true);
for (const [key, value] of Object.entries(staging)) {
  await check(`missing ${key}`, { environment: { [key]: '' } });
  await check(`lookalike ${key}`, { environment: { [key]: `${value}.example.test` } });
}
await check('production', { environment: { VERCEL_ENV: 'production' } });
await check('development', { environment: { VERCEL_ENV: 'development' } });
await check('signed out', { user: null });
await check('editable metadata', { user: { ...admin, app_metadata: {}, user_metadata: markers } });
await check('ordinary signup', { user: { id: CALLER_ID, email: 'person@example.test' } });
await check('unconfirmed', { user: { ...admin, email_confirmed_at: null } });
for (const email of [
  runActorEmail(other),
  runMemberEmail(run, 'buero'),
  `agent+${run}@werkflow-agents.test`,
  `${admin.email}.example.test`,
])
  await check('wrong address', { user: { ...admin, email } });
for (const app_metadata of [
  null,
  { werkflow_agent_run: run },
  { ...markers, werkflow_agent_run: other },
  { ...markers, werkflow_agent_journey: 'invoice' },
  { ...markers, werkflow_agent_issuance: undefined },
  { ...markers, werkflow_agent_issuance: ['ab'.repeat(24)] },
  { ...markers, werkflow_agent_issuance: 'bad' },
  { ...markers, werkflow_agent_retired: 'has_time_records' },
])
  await check('missing, invalid or retired marks', { user: { ...admin, app_metadata } });
const invalidRun = 'not-a-run';
await check('invalid run despite matching address and name', {
  user: {
    ...admin,
    email: `delivered+agent-admin-${invalidRun}@resend.dev`,
    app_metadata: { ...markers, werkflow_agent_run: invalidRun },
  },
  input: runOrganizationName(invalidRun),
});
await check('no current caller', { rechecked: null });
await check('different caller', { rechecked: { ...admin, id: ORGANIZATION_B } });
await check('changed issuance', {
  rechecked: { ...admin, app_metadata: { ...markers, werkflow_agent_issuance: 'cd'.repeat(24) } },
});
await check('padded name', { input: ` ${name} ` });
await check('other run name', { input: runOrganizationName(other) });
await check('normal company name', { input: 'Other company' });
await check('another organization already owned', { existing: true });
await check('no membership', { membership: [] });
for (const role of ['employee', 'buero'] as const)
  await check(role, { membership: [{ orgId: ORGANIZATION_A, role, name }] });
await check('foreign membership', { membership: [{ orgId: ORGANIZATION_B, role: 'admin', name }] });
await check('other memberships', {
  membership: [
    { orgId: ORGANIZATION_A, role: 'admin', name },
    { orgId: ORGANIZATION_B, role: 'employee' },
  ],
});
await check('foreign RPC result', { returnedId: ORGANIZATION_B });
await check('another owner', { organization: { admin_id: ORGANIZATION_B } });
await check('changed name', { organization: { name: runOrganizationName(other) } });
await check('different creation', { organization: { unique_code: 'OTHER1' } });
await check('another member', {
  organization: { organization_members: [member, { ...member, user_id: ORGANIZATION_B }] },
});
await check('failed creation', { creationFailed: true });
await check('unavailable proof', { readFailed: true });
await check('a refused insert leaves creation and billing intact', { insertFailed: true });

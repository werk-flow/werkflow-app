import { expect, spyOn, test } from 'bun:test';
import { chromium } from '@playwright/test';
import {
  readDev,
  readPhotoAttempts,
  runPhotoJourney,
  withStagingBrowser,
  type JourneyKit,
} from '../../../scripts/staging/kit';
import { factLine, runActorsQuery, runMemberEmail, runOrganizationName } from './runs';

const run = '20261125-1500-a1b2c3';
const adminEmail = `delivered+agent-admin-${run}@resend.dev`;
const actor = 'df60dd17-eb18-4f90-b2e1-4e16c80f4d15';
const organization = '847bb7bc-2a3a-48d0-81d1-eccac99ce962';

function fakeKit(lines: string[]): JourneyKit {
  const keys = {
    SUPABASE_DEV_ACCESS_TOKEN: 'made-up-access',
    SUPABASE_DEV_SECRET_KEY: 'made-up-secret',
    STRIPE_SANDBOX_KEY: 'made-up-sandbox',
    VERCEL_STAGING_BYPASS_SECRET: 'made-up-bypass',
  };
  const secrets = Object.values(keys);
  return {
    devRef: 'madeup',
    journey: 'photo-link',
    keys,
    secrets,
    log: (step, facts) => lines.push(factLine(step, facts, secrets)),
  };
}

test('a copied organization id opens neither the photo browser nor its readers', async () => {
  const kit = fakeKit([]);
  const copy = { id: organization, adminId: actor, runId: run };
  await expect(withStagingBrowser(kit, async () => {}, copy)).rejects.toThrow(/run organization/);
  await expect(readPhotoAttempts(kit, copy, organization)).rejects.toThrow(/run organization/);
  await expect(
    readDev(kit, copy, { table: 'automation_releases', columns: ['organization_id'] }),
  ).rejects.toThrow(/run organization/);
});

const admin = 'https://madeup.supabase.co/auth/v1/admin/users';
const sql = 'https://api.supabase.com/v1/projects/madeup/database/query/read-only';

async function failedCreation(
  reply: 'occupied' | 'unmarked' | 'lost' | 'race' | 'other-journey' | 'replaced' | { email: string },
) {
  const lines: string[] = [];
  const kit = fakeKit(lines);
  const calls: string[] = [];
  const traceable: string[] = [];
  const queries: string[] = [];
  let issuance: string | undefined;
  let journey: string | undefined;
  let createdEmail: string | undefined;
  const answer = async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.redirect} ${init?.method ?? 'GET'} ${url}`);
    if (!init || !('verbose' in init) || init.verbose !== false) traceable.push(url);
    if (url === sql && typeof init?.body === 'string') {
      queries.push(init.body);
      if (init.body.includes('select 1 from auth.users'))
        return Response.json(reply === 'occupied' ? [{}] : []);
      if (reply === 'unmarked') return Response.json([]);
      if (init.body.includes('from auth.users'))
        return Response.json([
          {
            id: actor,
            run_marker: run,
            retired_marker: null,
            email: adminEmail,
            created_at: '2026-11-25T15:00:00Z',
          },
        ]);
      if (init.body.includes('where name = $1'))
        return Response.json([{ id: organization, name: runOrganizationName(run), admin_id: actor }]);
      return Response.json([]);
    }
    if (url === admin && typeof init?.body === 'string') {
      journey = /"werkflow_agent_journey":"([^"]+)"/.exec(init.body)?.[1];
      issuance = /"werkflow_agent_issuance":"([a-f0-9]+)"/.exec(init.body)?.[1];
      createdEmail = /"email":"([^"]+)"/.exec(init.body)?.[1];
    }
    if (url === admin && (reply === 'unmarked' || reply === 'replaced'))
      return Response.json({
        id: reply === 'unmarked' ? actor : organization,
        email: adminEmail,
        app_metadata: {},
      });
    if (url === admin + '/' + actor && (init?.method ?? 'GET') === 'GET')
      return Response.json({
        id: actor,
        email: typeof reply === 'string' ? adminEmail : reply.email,
        app_metadata: {
          werkflow_agent_run: reply === 'lost' ? 'changed' : run,
          werkflow_agent_journey: reply === 'other-journey' ? 'invoice' : journey,
          werkflow_agent_issuance: reply === 'race' ? 'another-creation' : issuance,
        },
      });
    return new Response('unprintable provider body', { status: 503 });
  };
  const network = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(answer, { preconnect: fetch.preconnect }),
  );
  const browser = spyOn(chromium, 'launch').mockRejectedValue(new Error('Unexpected browser'));
  try {
    expect(
      await runPhotoJourney(kit, run, async () => {
        throw new Error('Unexpected browser');
      }),
    ).toBe(false);
    expect(browser).not.toHaveBeenCalled();
  } finally {
    browser.mockRestore();
    network.mockRestore();
  }
  // Bun's fetch tracing (BUN_CONFIG_VERBOSE_FETCH) would print these requests' keys.
  expect(traceable).toEqual([]);
  if (reply !== 'occupied') {
    expect(createdEmail).toBe(adminEmail);
    expect(journey).toBe('photo-link');
    expect(issuance).toMatch(/^[a-f0-9]{48}$/);
    expect(lines.join(' ')).not.toContain(issuance ?? '');
  }
  expect(lines.at(-1)).toContain('result=failed');
  expect(lines.join(' ')).not.toContain('@');
  expect(queries.join(' ')).not.toMatch(/\b(insert|update|delete|call)\b/i);
  return { calls: calls.filter((call) => call !== `manual POST ${sql}`), queries, log: lines.join(' ') };
}

test('an occupied run id stops before creation, re-key or cleanup', async () => {
  const { calls, queries, log } = await failedCreation('occupied');
  expect(calls).toEqual([]);
  expect(queries).toHaveLength(1);
  for (const mark of [run, adminEmail, runOrganizationName(run), 'werkflow_agent_run'])
    expect(queries[0]).toContain(mark);
  expect(log).toContain('Run id already in use');
});

test('a concurrent creation, replaced actor or changed Admin address cannot be re-keyed with the same run mark', async () => {
  for (const reply of [
    'race',
    'other-journey',
    'replaced',
    { email: `agent+${run}@werkflow-agents.test` },
    { email: runMemberEmail(run, 'employee') },
  ] as const) {
    const { calls, log } = await failedCreation(reply);
    expect(calls).toEqual([`manual POST ${admin}`, `manual GET ${admin}/${actor}`]);
    expect(log).toContain('nothing changed');
  }
});

test('an unmarked creation is reported by run and actor without trusting its id for cleanup', async () => {
  const { calls, queries, log } = await failedCreation('unmarked');
  expect(calls).toEqual([`manual POST ${admin}`]);
  expect(queries).toContain(JSON.stringify(runActorsQuery(run)));
  expect(log).toContain(`possible actor left on staging: run=${run} actor=${actor}`);
  expect(log).not.toContain('left=0');
});

test('a lost creation reply still cleans only this run and reports the actor and organization left', async () => {
  const { calls, queries, log } = await failedCreation('lost');
  expect(log).toContain(`possible actor left on staging: run=${run} actor=unknown`);
  expect(calls).toEqual([`manual POST ${admin}`, `manual GET ${admin}/${actor}`]);
  expect(queries.filter((body) => body === JSON.stringify(runActorsQuery(run)))).toHaveLength(2);
  expect(
    queries.filter((body) => body.includes('where name = $1') && body.includes(runOrganizationName(run))),
  ).toHaveLength(2);
  expect(
    queries.some(
      (body) =>
        body.includes('from public.organization_members') &&
        body.includes(runOrganizationName(run)) &&
        body.includes(actor) &&
        body.includes(organization),
    ),
  ).toBe(true);
  expect(log).toContain('Creating the actor answered 503');
  expect(log).not.toContain('unprintable provider body');
  expect(log).toContain('nothing changed');
  expect(log).toContain(`left on staging: run=${run} actor=${actor} organizations=${organization}`);
});

import { expect, spyOn, test } from 'bun:test';
import {
  readDev,
  readPhotoAttempts,
  runPhotoJourney,
  withStagingBrowser,
  type Kit,
} from '../../../scripts/staging/kit';
import { factLine, runActorEmail, runOrganizationName } from './runs';

const run = '20261125-1500-a1b2c3';
const actor = 'df60dd17-eb18-4f90-b2e1-4e16c80f4d15';
const organization = '847bb7bc-2a3a-48d0-81d1-eccac99ce962';

function fakeKit(lines: string[]): Kit {
  const keys = {
    SUPABASE_DEV_ACCESS_TOKEN: 'made-up-access',
    SUPABASE_DEV_SECRET_KEY: 'made-up-secret',
    STRIPE_SANDBOX_KEY: 'made-up-sandbox',
    VERCEL_STAGING_BYPASS_SECRET: 'made-up-bypass',
  };
  const secrets = Object.values(keys);
  return {
    devRef: 'madeup',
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

test('a lost creation reply still cleans only this run and reports the actor and organization left', async () => {
  const lines: string[] = [];
  const kit = fakeKit(lines);
  const admin = 'https://madeup.supabase.co/auth/v1/admin/users';
  const sql = 'https://api.supabase.com/v1/projects/madeup/database/query/read-only';
  const calls: string[] = [];
  const queries: string[] = [];
  const answer = async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.redirect} ${init?.method ?? 'GET'} ${url}`);
    if (url === sql && typeof init?.body === 'string') {
      queries.push(init.body);
      if (init.body.includes('from auth.users'))
        return Response.json([
          {
            id: actor,
            run_marker: run,
            retired_marker: null,
            email: runActorEmail(run),
            created_at: '2026-11-25T15:00:00Z',
          },
        ]);
      if (init.body.includes('where name = $1'))
        return Response.json([{ id: organization, name: runOrganizationName(run), admin_id: actor }]);
      return Response.json([]);
    }
    if (url === admin + '/' + actor)
      return Response.json({
        id: actor,
        email: runActorEmail(run),
        app_metadata: { werkflow_agent_run: 'changed' },
      });
    return new Response('unprintable provider body', { status: 503 });
  };
  const network = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(answer, { preconnect: fetch.preconnect }),
  );
  try {
    expect(
      await runPhotoJourney(kit, run, async () => {
        throw new Error('Unexpected browser');
      }),
    ).toBe(false);
  } finally {
    network.mockRestore();
  }
  expect(calls.filter((call) => call !== `manual POST ${sql}`)).toEqual([
    `manual POST ${admin}`,
    `manual GET ${admin}/${actor}`,
  ]);
  expect(
    queries.filter((body) => body.includes(runActorEmail(run)) && body.includes('and email = $4')),
  ).toHaveLength(2);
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
  expect(queries.join(' ')).not.toMatch(/\b(insert|update|delete|call)\b/i);
  expect(lines.join(' ')).toContain('Creating the actor answered 503');
  expect(lines.join(' ')).not.toContain('unprintable provider body');
  expect(lines.join(' ')).toContain('nothing changed');
  expect(lines.join(' ')).toContain(
    `left on staging: run=${run} actor=${actor} organizations=${organization}`,
  );
  expect(lines.at(-1)).toContain('result=failed');
});

import { createHmac } from 'node:crypto';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createClient, type Session } from '@supabase/supabase-js';
import { z } from 'zod';
import { expect, test } from '../support/fixtures';
import { testSupabaseClientOptions } from '../../golden/support/client-options';
import { createAdminClient } from '../../golden/support/db/shared';
import { requireEnv } from '../../golden/support/env';
import {
  createOrganizationWithSettings,
  createTestUser,
  goldenTestEmail,
  goldenTestOrganizationName,
} from '../../golden/support/seed';

// Who `confirm_caller` confirms, asked through the real Data API with real
// tokens of made-up people (docs/technical/caller-identity.md, "Confirming the
// caller"). Each token goes to Supabase Auth as well: the function may confirm
// nobody whom Auth refuses. supabase/tests/caller_confirmation.sql covers the
// states no API call can create, such as the session of an OAuth client.

/** The Supabase CLI signs every local stack with this published default; a cloud project has its own. */
const LOCAL_SIGNING_SECRET = 'super-secret-jwt-token-with-at-least-32-characters-long';

type Person = { id: string; email: string; session: Session };

const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

function sign(claims: Record<string, unknown>, secret = LOCAL_SIGNING_SECRET): string {
  const content = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}`;
  return `${content}.${createHmac('sha256', secret).update(content).digest('base64url')}`;
}

const claimsSchema = z.looseObject({ iat: z.number(), session_id: z.string() });

function claimsOf(person: Person): z.infer<typeof claimsSchema> {
  const payload = person.session.access_token.split('.')[1] ?? '';
  return claimsSchema.parse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
}

function without(claims: Record<string, unknown>, name: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(claims).filter(([key]) => key !== name));
}

async function ask(path: string, method: 'GET' | 'POST', token: string): Promise<unknown> {
  const response = await fetch(`${requireEnv('NEXT_PUBLIC_SUPABASE_URL')}${path}`, {
    method,
    headers: {
      apikey: requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
      authorization: `Bearer ${token}`,
    },
  });
  expect(response.status, `${path} answers instead of failing`).toBeLessThan(500);
  return response.ok ? response.json() : null;
}

const confirmedSchema = z.object({ user: z.object({ id: z.string() }) }).nullable();
const authSchema = z.object({ id: z.string() }).nullable();

/** Both answers to one token: the id each check returns, or null for a refusal. */
async function answers(token: string): Promise<{ confirmed: string | null; auth: string | null }> {
  const [confirmed, auth] = await Promise.all([
    ask('/rest/v1/rpc/confirm_caller', 'POST', token),
    ask('/auth/v1/user', 'GET', token),
  ]);
  return {
    confirmed: confirmedSchema.parse(confirmed)?.user.id ?? null,
    auth: authSchema.parse(auth)?.id ?? null,
  };
}

async function signIn(email: string, password: string): Promise<Session> {
  const client = createClient(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
    testSupabaseClientOptions,
  );
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(`Sign-in of ${email} failed: ${error?.message}`);
  return data.session;
}

async function createPerson(label: string, runId: string): Promise<Person> {
  const id = crypto.randomUUID();
  const email = goldenTestEmail(`caller-${label}`, runId);
  const password = `Caller!${runId}2026`;
  await createTestUser(createAdminClient(), { id, email, password, firstName: 'Kim', lastName: label });
  return { id, email, session: await signIn(email, password) };
}

test.describe('Caller identity @AUDIT-SECURITY-CALLER-IDENTITY', () => {
  test('the function confirms a valid session and nobody whom Auth refuses', async ({ world }) => {
    const admin = createAdminClient();
    const person = await createPerson('valid', world.runId);
    const other = await createPerson('other', world.runId);
    const own = { confirmed: person.id, auth: person.id };
    const refused = { confirmed: null, auth: null };
    /** Auth accepts these; this app never issues them, so the function does not confirm them. */
    const onlyAuth = { confirmed: null, auth: person.id };
    const claims = claimsOf(person);

    expect(await answers(person.session.access_token), 'the token Auth issued').toEqual(own);
    expect(await answers(sign(claims)), 'the same claims signed by this test').toEqual(own);

    const [header, , signature] = person.session.access_token.split('.');
    const cases = [
      [
        'expired within the 30 seconds the Data API allows',
        sign({ ...claims, exp: claims.iat - 1 }),
        refused,
      ],
      ['expired an hour ago', sign({ ...claims, exp: claims.iat - 3600 }), refused],
      ['not valid yet', sign({ ...claims, nbf: claims.iat + 3600 }), refused],
      ['signed with another secret', sign(claims, 'another-secret-with-at-least-32-characters'), refused],
      ['unsigned', `${encode({ alg: 'none', typ: 'JWT' })}.${encode(claims)}.`, refused],
      [
        'another person written into it',
        `${header}.${encode({ ...claims, sub: other.id })}.${signature}`,
        refused,
      ],
      ['without an audience', sign(without(claims, 'aud')), refused],
      ['a session that does not exist', sign({ ...claims, session_id: crypto.randomUUID() }), refused],
      ['a person who does not exist', sign({ ...claims, sub: crypto.randomUUID() }), refused],
      ['another audience', sign({ ...claims, aud: 'other-service' }), onlyAuth],
      ['without an expiry', sign(without(claims, 'exp')), onlyAuth],
      ['without session_id', sign(without(claims, 'session_id')), onlyAuth],
      [
        'the session of another person',
        sign({ ...claims, session_id: claimsOf(other).session_id }),
        onlyAuth,
      ],
      ['of an OAuth client', sign({ ...claims, client_id: crypto.randomUUID() }), onlyAuth],
    ] as const;
    for (const [label, token, expected] of cases) {
      expect(await answers(token), `A token ${label}`).toEqual(expected);
    }
    expect(await ask('/rest/v1/rpc/confirm_caller', 'POST', requireEnv('SUPABASE_SECRET_KEY'))).toBeNull();

    const refusedAfter = async (label: string, change: (person: Person) => Promise<unknown>) => {
      const changed = await createPerson(label, world.runId);
      const token = changed.session.access_token;
      expect(await answers(token), `Before: ${label}`).toEqual({ confirmed: changed.id, auth: changed.id });
      await change(changed);
      expect(await answers(token), `After: ${label}`).toEqual(refused);
      return changed;
    };
    await refusedAfter('signed-out', ({ session }) =>
      admin.auth.admin.signOut(session.access_token, 'local'),
    );
    await refusedAfter('banned', ({ id }) => admin.auth.admin.updateUserById(id, { ban_duration: '1h' }));
    await refusedAfter('deleted', ({ id }) => admin.auth.admin.deleteUser(id));
    const softDeleted = await refusedAfter('soft-deleted', ({ id }) => admin.auth.admin.deleteUser(id, true));
    // A soft delete changes the address, so the world's cleanup would not find the account.
    await admin.auth.admin.deleteUser(softDeleted.id);
  });

  test('the app answers from one request, falls back to Auth, and grants nothing when neither check completes', async ({
    world,
  }) => {
    const database = createAdminClient();
    const [admin, employee, foreigner, signedOut] = [
      await createPerson('admin', world.runId),
      await createPerson('employee', world.runId),
      await createPerson('foreigner', world.runId),
      await createPerson('left', world.runId),
    ];
    const organizationId = crypto.randomUUID();
    const foreignOrganizationId = crypto.randomUUID();
    await createOrganizationWithSettings(
      database,
      organizationId,
      goldenTestOrganizationName('Eigen', world.runId),
      admin.id,
    );
    await createOrganizationWithSettings(
      database,
      foreignOrganizationId,
      goldenTestOrganizationName('Fremd', world.runId),
      foreigner.id,
    );
    await database
      .from('organization_members')
      .insert({ organization_id: organizationId, user_id: employee.id, role: 'employee' })
      .throwOnError();
    await database.auth.admin.signOut(signedOut.session.access_token, 'local');

    const child = spawn('bun', ['lib/testing/fixtures/caller-identity-live.ts'], {
      cwd: resolve(__dirname, '../../..'),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
    const exit = new Promise<number | null>((settle, reject) => {
      child.once('error', reject);
      child.once('close', settle);
    });
    child.stdin.end(
      JSON.stringify({
        url: requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
        secretKey: requireEnv('SUPABASE_SECRET_KEY'),
        organizationId,
        foreignOrganizationId,
        admin,
        employee,
        foreigner,
        signedOut,
      }),
    );
    expect(await exit, output).toBe(0);
  });
});

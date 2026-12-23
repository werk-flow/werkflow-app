import { createHmac } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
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

// Who the server takes a caller for, with real sessions of made-up people
// (lib/data/cached.ts). The memberships are read beside Supabase Auth's answer,
// so this proves that they never admit anybody Auth refuses.
// tests/audit/support/caller-identity-live.ts holds the assertions: it runs the
// server's own code, which only Bun can load.

/** The Supabase CLI signs every local stack with this published default; a cloud project has its own. */
const LOCAL_SIGNING_SECRET = 'super-secret-jwt-token-with-at-least-32-characters-long';

type Person = { id: string; email: string; session: Session };

const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

function sign(claims: Record<string, unknown>, secret = LOCAL_SIGNING_SECRET): string {
  const content = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}`;
  return `${content}.${createHmac('sha256', secret).update(content).digest('base64url')}`;
}

/** The person with a token of changed claims, signed with the given secret. */
function withToken(person: Person, changes: Record<string, unknown>, secret?: string): Person {
  const payload = person.session.access_token.split('.')[1] ?? '';
  const claims = z.looseObject({}).parse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
  return { ...person, session: { ...person.session, access_token: sign({ ...claims, ...changes }, secret) } };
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

let child: ChildProcess | undefined;
// A failed or timed-out test leaves the process running; a killed one closes its standard input.
test.afterEach(() => child?.kill('SIGKILL'));

test('Supabase Auth alone decides who is asking while the memberships are read beside it @AUDIT-SECURITY-CALLER-IDENTITY', async ({
  world,
}) => {
  const database = createAdminClient();
  const admin = await createPerson('admin', world.runId);
  const employee = await createPerson('employee', world.runId);
  const foreigner = await createPerson('foreigner', world.runId);
  const signedOut = await createPerson('signed-out', world.runId);
  const banned = await createPerson('banned', world.runId);
  const deleted = await createPerson('deleted', world.runId);
  const organizationId = crypto.randomUUID();
  const foreignOrganizationId = crypto.randomUUID();
  for (const [id, label, owner] of [
    [organizationId, 'Eigen', admin],
    [foreignOrganizationId, 'Fremd', foreigner],
  ] as const) {
    const name = goldenTestOrganizationName(label, world.runId);
    await createOrganizationWithSettings(database, id, name, owner.id);
  }
  // The refused are members too: only Auth's answer stands between them and the organization.
  await database
    .from('organization_members')
    .insert(
      [employee, signedOut, banned].map(({ id }) => ({
        organization_id: organizationId,
        user_id: id,
        role: 'employee' as const,
      })),
    )
    .throwOnError();
  for (const { error } of [
    await database.auth.admin.signOut(signedOut.session.access_token, 'local'),
    await database.auth.admin.updateUserById(banned.id, { ban_duration: '1h' }),
    await database.auth.admin.deleteUser(deleted.id),
  ])
    expect(error).toBeNull();

  const server = spawn('bun', [require.resolve('../support/caller-identity-live.ts')], {
    cwd: resolve(__dirname, '../../..'),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  child = server;
  let output = '';
  server.stdout.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  server.stderr.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  const exit = new Promise<number | null>((settle, reject) => {
    server.once('error', reject);
    server.once('close', settle);
  });
  server.stdin.write(
    `${JSON.stringify({
      url: requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
      secretKey: requireEnv('SUPABASE_SECRET_KEY'),
      organizationId,
      foreignOrganizationId,
      admin,
      employee,
      foreigner,
      refused: {
        signedOut,
        banned,
        deleted,
        expired: withToken(employee, { exp: 1 }),
        forged: withToken(employee, {}, 'another-secret-with-at-least-32-characters'),
      },
    })}\n`,
  );
  expect(await exit, output).toBe(0);
});

import {
  combineChunks,
  createChunks,
  createServerClient,
  stringFromBase64URL,
  stringToBase64URL,
} from '@supabase/ssr';
import { z } from 'zod';

import { COMPANY, todaysJobNumbers } from '../../../../lib/testing/load/company-seed';
import type { PersonIds } from '../../../../lib/testing/load/replay-plan';
import { testSupabaseClientOptions } from '../../../golden/support/client-options';
import { createAdminClient } from '../../../golden/support/db/shared';
import { ensureEmployedSince, giveEmployeesWorkSchedules } from '../../../golden/support/db/personnel';
import { requireEnv } from '../../../golden/support/env';
import { createTestUser, goldenTestEmail } from '../../../golden/support/seed';
import type { TestUser, TestWorld } from '../../../golden/support/world';

// The 40 people of the morning clock-in measurement: each a real user with a real sign-in.

/** One person's cookies, as one browser keeps them. */
export type CookieJar = Map<string, string>;
export type Person = PersonIds & { user: TestUser; cookies: CookieJar };

const OFFICE_MEMBERS = 3;

/** Fills the world's company up to 40 people: 1 Admin, 4 Büro and 35 in the field. */
export async function createPeople(
  world: TestWorld,
  historyStart: string,
): Promise<{ office: TestUser[]; field: TestUser[] }> {
  const admin = createAdminClient();
  const newUser = (label: string, index: number): TestUser => ({
    id: crypto.randomUUID(),
    email: goldenTestEmail(`${label}-${index}`, world.runId),
    password: `Morgen-${crypto.randomUUID()}`,
    firstName: label === 'office' ? 'Büro' : 'Monteur',
    lastName: `Nummer ${index}`,
  });
  const office = Array.from({ length: OFFICE_MEMBERS }, (_, index) => newUser('office', index));
  // The world brings two field workers of its own.
  const field = Array.from({ length: COMPANY.fieldWorkers - 2 }, (_, index) => newUser('field', index));
  for (const user of [...office, ...field]) await createTestUser(admin, user);
  const { error } = await admin.from('organization_members').insert(
    [...office, ...field].map((user) => ({
      organization_id: world.orgId,
      user_id: user.id,
      role: office.includes(user) ? ('buero' as const) : ('employee' as const),
    })),
  );
  if (error) throw new Error(`The memberships failed: ${error.message}`);
  const everyone = {
    office: [world.users.admin, world.users.buero, ...office],
    field: [world.users.employee, world.removableEmployee, ...field],
  };
  await ensureEmployedSince({
    organizationId: world.orgId,
    userIds: [...everyone.office, ...everyone.field].map((user) => user.id),
    date: historyStart,
  });
  await giveEmployeesWorkSchedules({
    organizationId: world.orgId,
    actorUserId: world.users.admin.id,
    validFrom: historyStart,
    weekdayMinutes: 480,
    weekendMinutes: 0,
    note: 'Fünf Jahre Betrieb',
  });
  return everyone;
}

async function signIn(user: TestUser, organizationId: string): Promise<CookieJar> {
  const cookies: CookieJar = new Map([['current_org_id', organizationId]]);
  const client = createServerClient(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
    {
      global: { ...testSupabaseClientOptions.global },
      cookies: {
        getAll: async () => [...cookies].map(([name, value]) => ({ name, value })),
        setAll: async (updates) => {
          for (const { name, value, options } of updates)
            if (options.maxAge !== undefined && options.maxAge <= 0) cookies.delete(name);
            else cookies.set(name, value);
        },
      },
    },
  );
  const { data, error } = await client.auth.signInWithPassword({
    email: user.email,
    password: user.password,
  });
  if (error || data.user?.id !== user.id)
    throw new Error(`A sign-in failed: ${error?.code ?? 'other identity'}`);
  return cookies;
}

const SESSION_COOKIE = /^(sb-.+-auth-token)(?:\.\d+)?$/;
const PREFIX = 'base64-';
const sessionSchema = z.looseObject({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_at: z.number(),
});

async function readSession(cookies: CookieJar) {
  const key = [...cookies.keys()]
    .map((name) => SESSION_COOKIE.exec(name)?.[1])
    .find((name) => name !== undefined);
  const value = key ? await combineChunks(key, (name) => cookies.get(name)) : null;
  if (!key || !value) throw new Error('The person has no session cookie.');
  const text = value.startsWith(PREFIX) ? stringFromBase64URL(value.slice(PREFIX.length)) : value;
  return { key, session: sessionSchema.parse(JSON.parse(text)) };
}

export async function accessToken(cookies: CookieJar): Promise<string> {
  return (await readSession(cookies)).session.access_token;
}

/**
 * A night has passed: the session says that its token has run out, so the app's first request gets a
 * new one from Auth, as at seven in the morning. The refresh itself is real.
 */
export async function expireSession(cookies: CookieJar): Promise<void> {
  const { key, session } = await readSession(cookies);
  for (const name of [...cookies.keys()]) if (SESSION_COOKIE.test(name)) cookies.delete(name);
  const expired = { ...session, expires_at: Math.floor(Date.now() / 1000) - 3_600 };
  for (const chunk of createChunks(key, `${PREFIX}${stringToBase64URL(JSON.stringify(expired))}`))
    cookies.set(chunk.name, chunk.value);
}

/** The field workers in the seed's order, each with today's jobs and an own session. */
export async function fieldPeople(
  world: TestWorld,
  field: readonly TestUser[],
  jobId: (number: number) => string,
): Promise<Person[]> {
  const { data, error } = await createAdminClient()
    .from('employee_records')
    .select('id, user_id')
    .eq('organization_id', world.orgId);
  if (error) throw new Error(`The employee records failed: ${error.message}`);
  const records = new Map(data.map((record) => [record.user_id, record.id]));
  // The seed numbers the recorded person first, then everybody by id (company-seed.ts, "workers").
  const [first, ...rest] = field;
  if (!first) throw new Error('The company has no field workers.');
  const ordered = [first, ...rest.sort((left, right) => (left.id < right.id ? -1 : 1))];
  const people: Person[] = [];
  for (const [index, user] of ordered.entries()) {
    const recordId = records.get(user.id);
    if (!recordId) throw new Error('A field worker has no employee record.');
    people.push({
      user,
      userId: user.id,
      recordId,
      jobIds: todaysJobNumbers(index).map(jobId),
      jobNumbers: todaysJobNumbers(index).map((number) => `AUF-${number}`),
      cookies: await signIn(user, world.orgId),
    });
  }
  return people;
}

export async function signInAll(users: readonly TestUser[], organizationId: string): Promise<CookieJar[]> {
  const jars: CookieJar[] = [];
  for (const user of users) jars.push(await signIn(user, organizationId));
  return jars;
}

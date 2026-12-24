import { spawn } from 'node:child_process';
import { expect } from '@playwright/test';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { createClient } from '@supabase/supabase-js';
import { FIELD_SYNC_OPERATIONS_PATH } from '@werkflow/contracts/operations';
import { storedTimeEventSchema } from '@werkflow/domain/time-outbox-schema';
import { timeEventEnvelope } from '@werkflow/domain/time-outbox-send';
import { z } from '@/lib/zod';
import { testSupabaseClientOptions } from '../../golden/support/client-options';
import { requireEnv } from '../../golden/support/env';
import { createAdminClient } from '../../golden/support/db/shared';
import type { TestUser, TestWorld } from '../../golden/support/world';

// Drives the phone app's own session and outbox in a Bun process (apps/mobile/e2e/replay-phone.ts), and
// reads what the server recorded of its events. A phone here has no screen: the device flows own those.

/** An event as the phone holds it. */
const heldSchema = z.array(
  z.looseObject({
    operationId: z.string(),
    capturedAt: z.string(),
    verdict: z.object({ outcome: z.string(), code: z.string() }).nullable(),
  }),
);
const tappedSchema = z.object({ saved: z.literal('on_device'), operationId: z.string() });

/** Starts a phone nobody is signed in on. End it with `stop`. */
export function startReplayPhone(backendUrl: string) {
  const root = resolve(__dirname, '../../..');
  const child = spawn(
    'bun',
    [
      resolve(root, 'apps/mobile/e2e/replay-phone.ts'),
      requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
      requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
      backendUrl,
    ],
    { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let failure = '';
  child.stderr.on('data', (chunk: Buffer) => (failure += chunk.toString('utf8')));
  const answers = createInterface({ input: child.stdout })[Symbol.asyncIterator]();

  /** Commands run one after the other: each answer belongs to the command before it. */
  async function ask(command: Record<string, unknown>): Promise<unknown> {
    child.stdin.write(`${JSON.stringify(command)}\n`);
    const answer = await answers.next();
    if (answer.done) throw new Error(`The phone ended at ${String(command.do)}: ${failure}`);
    return JSON.parse(answer.value);
  }

  return {
    signIn: ({ email, password }: TestUser) => ask({ do: 'signIn', email, password }),
    /** The person signs out and leaves what waits. */
    leave: () => ask({ do: 'signOut' }),
    choose: (organizationId: string) => ask({ do: 'choose', organizationId }),
    network: (is: 'on' | 'off' | 'answers-lost') => ask({ do: 'network', is }),
    /** Taps the clock and answers the operation the phone holds for it. */
    tap: async (action: 'start' | 'end') => tappedSchema.parse(await ask({ do: 'tap', action })).operationId,
    /** Sends what it can, and answers whether the person is still signed in. */
    send: () => ask({ do: 'send' }),
    held: async (userId: string, organizationId: string) =>
      heldSchema.parse(await ask({ do: 'held', userId, organizationId })),
    stop: () => void child.kill(),
  };
}

/** Sends one event with somebody's token for `organizationId`, past every guard of the phone: the server answers `verdict`. */
export async function expectVerdictPastThePhone(
  backendUrl: string,
  { email, password }: TestUser,
  organizationId: string,
  event: unknown,
  verdict: { outcome: string; code: string },
): Promise<void> {
  const { data, error } = await createClient(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
    testSupabaseClientOptions,
  ).auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Sign-in of ${email} failed: ${error.message}`);
  const response = await fetch(new URL(FIELD_SYNC_OPERATIONS_PATH, backendUrl), {
    method: 'POST',
    headers: {
      authorization: `Bearer ${data.session.access_token}`,
      'content-type': 'application/json',
      'x-werkflow-organization': organizationId,
    },
    body: JSON.stringify({
      operations: [timeEventEnvelope(storedTimeEventSchema.parse(event), new Date())],
    }),
  });
  expect(await response.json()).toEqual({ results: [expect.objectContaining(verdict)] });
}

/** The office suspends a member's access or gives it back, as the personnel record's own actions do. */
export async function setAccess(
  world: TestWorld,
  member: TestUser,
  kind: 'suspend_now' | 'activate_now',
): Promise<void> {
  const admin = createAdminClient();
  const { data: record } = await admin
    .from('employee_records')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('user_id', member.id)
    .single()
    .throwOnError();
  await admin
    .rpc('set_personnel_access_transition', {
      p_actor_id: world.users.admin.id,
      p_organization_id: world.orgId,
      p_employee_record_id: record.id,
      // The first change of a person's access is the suspension.
      p_expected_version: kind === 'suspend_now' ? 0 : 1,
      p_transition_kind: kind,
      p_effective_at: new Date().toISOString(),
      p_reason: 'Zugang geändert',
      p_operation_id: crypto.randomUUID(),
      p_request_hash: 'c'.repeat(64),
    })
    .throwOnError();
}

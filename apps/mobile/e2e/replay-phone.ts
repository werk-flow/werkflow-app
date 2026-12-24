import { createInterface } from 'node:readline';
import { z } from '@werkflow/contracts/zod';
import { createFieldSyncClient } from '../src/api/field-sync-client';
import { createOutbox } from '../src/outbox/outbox';
import { createOutboxStore } from '../src/outbox/outbox-store';
import { createAuth } from '../src/session/auth';
import { memoryVault, THIS_APP } from '../src/session/fixtures';
import { createSession } from '../src/session/session';
import { createSessionStore } from '../src/session/session-store';
import { clearingDay, createDayStore } from '../src/store/day-store';
import { createDeviceStore } from '../src/store/device-store';
import { memoryDatabase } from '../src/store/fixtures';

// One phone in a process of its own, for the replay against the real server
// (tests/audit/security/phone-outbox.spec.ts). Everything in it is the app's own code but the parts of
// the device: the network, the key store and the database file. It reads one command a line and
// answers each with one line.
const [supabaseUrl, publishableKey, backendUrl] = process.argv.slice(2);
if (!supabaseUrl || !publishableKey || !backendUrl)
  throw new Error(
    'Usage: bun apps/mobile/e2e/replay-phone.ts <Supabase URL> <publishable key> <backend URL>',
  );

const commandSchema = z.discriminatedUnion('do', [
  z.object({ do: z.literal('signIn'), email: z.string(), password: z.string() }),
  z.object({ do: z.literal('signOut') }),
  z.object({ do: z.literal('choose'), organizationId: z.string() }),
  /** `answers-lost`: the server gets a request, and the phone never hears of it. */
  z.object({ do: z.literal('network'), is: z.enum(['on', 'off', 'answers-lost']) }),
  z.object({ do: z.literal('tap'), action: z.enum(['start', 'end']) }),
  z.object({ do: z.literal('send') }),
  z.object({ do: z.literal('held'), userId: z.string(), organizationId: z.string() }),
]);

let network: 'on' | 'off' | 'answers-lost' = 'on';
const overNetwork: typeof fetch = Object.assign(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    if (network === 'off') throw new TypeError('no connection');
    const answer = await fetch(input, init);
    if (network === 'answers-lost') throw new TypeError('connection lost');
    return answer;
  },
  { preconnect: () => undefined },
);

const device = createDeviceStore(memoryDatabase().parts);
const store = createOutboxStore(device);
const session = createSession({
  store: clearingDay(createSessionStore(memoryVault().vault), createDayStore(device)),
  auth: createAuth({ url: supabaseUrl, publishableKey }, overNetwork),
});
const client = createFieldSyncClient({ session, app: THIS_APP, backendUrl, send: overNetwork });
const outbox = createOutbox({ session, client, store, createId: () => crypto.randomUUID() });

async function run(command: z.infer<typeof commandSchema>): Promise<unknown> {
  switch (command.do) {
    case 'signIn': {
      const result = await session.signIn(command.email, command.password);
      await client.checkAccess();
      await outbox.send();
      return result;
    }
    case 'signOut':
      session.signOutHere();
      return null;
    case 'choose': {
      const result = await client.chooseOrganization(command.organizationId);
      await outbox.send();
      return result;
    }
    case 'network':
      network = command.is;
      return null;
    case 'tap': {
      const tap = outbox.tap(
        command.action,
        command.action === 'start' ? { kind: 'work', allocationKind: 'unallocated', jobId: null } : null,
        null,
      );
      if (!tap) throw new Error('Nobody is signed in.');
      return { saved: await outbox.save(tap), operationId: tap.operationId };
    }
    case 'send':
      await outbox.send();
      // The answer to a check that a refusal started, or to a new one.
      await client.checkAccess();
      return session.state().status;
    case 'held':
      return (await store.read(command)).outbox.events;
  }
}

for await (const line of createInterface({ input: process.stdin }))
  process.stdout.write(`${JSON.stringify(await run(commandSchema.parse(JSON.parse(line))))}\n`);

import { FIELD_SYNC_ME_PATH } from '@werkflow/contracts/me';
import { fieldSyncBatchSchema, fieldSyncEnvelopeSchema } from '@werkflow/contracts/operations';
import { timeTransitionPayloadSchema } from '@werkflow/contracts/time-transition';
import { z } from '@werkflow/contracts/zod';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { WORKING } from '@werkflow/domain/fixtures/clock-state';
import { createFieldSyncClient } from '../api/field-sync-client';
import {
  ANNA,
  BEN,
  memoryVault,
  meOf,
  ORGANIZATION,
  OTHER_ORGANIZATION,
  scriptedAuth,
  settled,
  tokensOf,
} from '../session/fixtures';
import { createSession } from '../session/session';
import { createSessionStore } from '../session/session-store';
import { clearingDay, createDayStore } from '../store/day-store';
import { createDeviceStore } from '../store/device-store';
import { memoryDatabase } from '../store/fixtures';
import { createLeaving } from './leaving';
import { createOutbox, type ClockTap } from './outbox';
import { createOutboxStore } from './outbox-store';
import { createUnsentTime } from './unsent-time';

export const anna = { userId: ANNA, organizationId: ORGANIZATION };
export const annaElsewhere = { userId: ANNA, organizationId: OTHER_ORGANIZATION };
export const ben = { userId: BEN, organizationId: ORGANIZATION };

/** The clock as the server last answered it: Anna works, version 3. */
export const clock = { state: { ...WORKING, organizationId: ORGANIZATION }, readAt: new Date(0) };
export const BREAK = { kind: 'break', allocationKind: 'none' } as const;

const envelopeSchema = fieldSyncEnvelopeSchema.extend({ payload: timeTransitionPayloadSchema });
type Sent = z.infer<typeof envelopeSchema> & {
  /** Whose token carried it, and for which organization. */
  bearer: string;
  organization: string | null;
};
/** What the server makes of one operation; `cut` breaks the connection. */
export type Reply = 'cut' | Response | { outcome: string; code: string; state?: object };

export const accepted = (version: number) => ({
  outcome: 'accepted',
  code: 'accepted',
  state: { sessionId: WORKING.sessionId, segmentId: null, version },
});

export const newPhone = () => ({ database: memoryDatabase(), vault: memoryVault().vault });

/** The app on `phone`, with everything of its own but the server and Supabase Auth. Another one on the same phone is a restart. */
export function app(phone = newPhone()) {
  const server: {
    reply: (sent: Sent, count: number) => Reply | Promise<Reply>;
    me: (userId: string, organization: string | null) => Response;
    sent: Sent[];
    asked: number;
  } = {
    reply: (_, count) => accepted(3 + count),
    me: (userId, organization) => Response.json(meOf(userId, organization ?? ORGANIZATION)),
    sent: [],
    asked: 0,
  };
  const { auth } = scriptedAuth({
    signIn: async (email) => ({
      kind: 'session',
      tokens: email.startsWith('ben') ? tokensOf(BEN, 'ben') : tokensOf(ANNA, 'anna'),
    }),
  });
  const device = createDeviceStore(phone.database.parts);
  const store = createOutboxStore(device);
  const session = createSession({
    store: clearingDay(createSessionStore(phone.vault), createDayStore(device)),
    auth,
  });
  const send: typeof fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const bearer = headers.get('authorization')?.includes('ben') ? BEN : ANNA;
      const organization = headers.get('x-werkflow-organization');
      if (String(input).endsWith(FIELD_SYNC_ME_PATH)) {
        server.asked += 1;
        return server.me(bearer, organization);
      }
      const { operations } = fieldSyncBatchSchema.parse(JSON.parse(String(init?.body)));
      if (operations.length !== 1) throw new Error('One request carries one event.');
      const sent = { ...envelopeSchema.parse(operations[0]), bearer, organization };
      server.sent.push(sent);
      const stopped = new Promise<never>((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      );
      const reply = await Promise.race([server.reply(sent, server.sent.length), stopped]);
      if (reply === 'cut') throw new Error('no connection');
      return reply instanceof Response
        ? reply
        : Response.json({ results: [{ operationId: sent.operationId, ...reply }] });
    },
    { preconnect: () => undefined },
  );
  const client = createFieldSyncClient({ session, backendUrl: 'https://server.example.test', send });
  const outbox = createOutbox({ session, client, store, createId: () => crypto.randomUUID() });
  const leaving = createLeaving({ session, store, send: outbox.send });
  const confirmed: { clock: LiveClockState | null } = { clock: null };
  const unsent = createUnsentTime({ session, store, send: outbox.send, confirmed: () => confirmed.clock });

  const signIn = async (name: 'anna' | 'ben'): Promise<void> => {
    await session.signIn(`${name}@example.test`, 'x');
    await client.checkAccess();
    await outbox.send();
  };
  /** One press on the clock, before anything of it is stored. */
  const press = (action: ClockTap['action'], selection: ClockTap['selection'] = null): ClockTap => {
    const tap = outbox.tap(action, selection, clock);
    if (!tap) throw new Error('Nobody is signed in.');
    return tap;
  };
  const operationsOf = async (owner = anna) =>
    (await store.read(owner)).outbox.events.map(({ operationId }) => operationId);
  return {
    phone,
    server,
    store,
    session,
    client,
    outbox,
    leaving,
    unsent,
    confirmed,
    signIn,
    press,
    operationsOf,
  };
}

/** Lets a pass that needs several turns of the store come to its end. */
export async function quiet(): Promise<void> {
  for (let turn = 0; turn < 50; turn += 1) await settled();
}

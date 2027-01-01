import { FIELD_SYNC_ME_PATH } from '@werkflow/contracts/me';
import { fieldSyncBatchSchema, fieldSyncEnvelopeSchema } from '@werkflow/contracts/operations';
import { UPDATE_REQUIRED } from '@werkflow/contracts/outcomes';
import { timeTransitionPayloadSchema } from '@werkflow/contracts/time-transition';
import { z } from '@werkflow/contracts/zod';
import { WORKING } from '@werkflow/domain/fixtures/clock-state';
import { createFieldSyncClient } from '../api/field-sync-client';
import { createClock } from '../clock/clock';
import { ownClockAnswer } from '../clock/fixtures';
import { createOwnTime } from '../own-time/own-time-store';
import {
  ANNA,
  BEN,
  memoryVault,
  meOf,
  ORGANIZATION,
  OTHER_ORGANIZATION,
  scriptedAuth,
  settled,
  THIS_APP,
  tokensOf,
} from '../session/fixtures';
import { createPhoneClock } from '../session/phone-clock';
import { createSession } from '../session/session';
import { createSessionStore } from '../session/session-store';
import { createPhotoStore } from '../photos/photo-store';
import { createReportStore } from '../reports/report-store';
import { clearingDay, createDayStore } from '../store/day-store';
import { createDeviceStore } from '../store/device-store';
import { memoryDatabase } from '../store/fixtures';
import { createOutcomeStore } from '../visit-outcome/outcome-store';
import { createLeaving } from './leaving';
import { createOutbox, type ClockTap } from './outbox';
import { createOutboxStore } from './outbox-store';
import { createUnsentTime } from './unsent-time';
import { createUnsentWork } from './unsent-work';

export const anna = { userId: ANNA, organizationId: ORGANIZATION };
export const annaElsewhere = { userId: ANNA, organizationId: OTHER_ORGANIZATION };
export const ben = { userId: BEN, organizationId: ORGANIZATION };

/** The clock as the server last answered it: Anna works, version 3. */
export const clock = { state: { ...WORKING, organizationId: ORGANIZATION }, readAt: new Date(0) };
/** When the server confirmed that clock. Its shift would be unusually long a day later, so a test about it runs then. */
export const CONFIRMED = new Date(ownClockAnswer.confirmedAt);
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

/** The server's answer to a read of the clock: the person's session runs, at `sessionVersion`. */
export const clockOf = (userId: string, organization: string | null, sessionVersion: number, change = {}) =>
  Response.json({
    ...ownClockAnswer,
    userId,
    organizationId: organization ?? ORGANIZATION,
    sessionVersion,
    status: 'working',
    currentActivity: ownClockAnswer.resumeActivity,
    currentJob: ownClockAnswer.resumeJob,
    ...change,
  });

/** The change of `clockOf` for a person who is not clocked in. */
export const CLOCKED_OUT = {
  status: 'clocked_out',
  captureModel: 'none',
  sessionId: null,
  sessionVersion: null,
  currentSegmentId: null,
  currentActivity: null,
  currentJob: null,
};

export const newPhone = () => ({ database: memoryDatabase(), vault: memoryVault().vault });

/** The app on `phone`, with everything of its own but the server and Supabase Auth. Another one on the same phone is a restart. */
export function app(phone = newPhone(), parts = phone.database.parts) {
  const server: {
    reply: (sent: Sent, count: number) => Reply | Promise<Reply>;
    me: (userId: string, organization: string | null) => Response | Promise<Response>;
    /** The answer to a read of the clock; `cut` breaks the connection. */
    clock: (userId: string, organization: string | null) => 'cut' | Response | Promise<'cut' | Response>;
    /** How far this phone's clock is ahead of the server's, in milliseconds. */
    phoneAhead: number;
    sent: Sent[];
    asked: number;
    history: () => Response | Promise<Response>;
    clocksRead: number;
  } = {
    reply: (_, count) => accepted(3 + count),
    me: (userId, organization) => Response.json(meOf(userId, organization ?? ORGANIZATION)),
    clock: (userId, organization) => clockOf(userId, organization, 3),
    phoneAhead: 0,
    sent: [],
    asked: 0,
    history: () => {
      throw new Error('No history expected.');
    },
    clocksRead: 0,
  };
  const answers: Parameters<typeof scriptedAuth>[0] = {
    signIn: async (email) => ({
      kind: 'session',
      tokens: email.startsWith('ben') ? tokensOf(BEN, 'ben') : tokensOf(ANNA, 'anna'),
    }),
    // Only a test that lets hours pass renews a token, and it does so without signal.
    refresh: async () => ({ kind: 'offline' }),
  };
  const { auth } = scriptedAuth(answers);
  const device = createDeviceStore(parts);
  const store = createOutboxStore(device);
  const session = createSession({
    store: clearingDay(createSessionStore(phone.vault), createDayStore(device)),
    auth,
  });
  const answer = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    const bearer = headers.get('authorization')?.includes('ben') ? BEN : ANNA;
    const organization = headers.get('x-werkflow-organization');
    if (String(input).endsWith(FIELD_SYNC_ME_PATH)) {
      server.asked += 1;
      return server.me(bearer, organization);
    }
    if (String(input).includes('/v1/time?')) return server.history();
    if (String(input).endsWith('/v1/clock')) {
      server.clocksRead += 1;
      const reply = await server.clock(bearer, organization);
      if (reply === 'cut') throw new Error('no connection');
      return reply;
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
  };
  const send: typeof fetch = Object.assign(
    async (...asked: Parameters<typeof answer>) => {
      const response = await answer(...asked);
      response.headers.set('date', new Date(Date.now() - server.phoneAhead).toUTCString());
      return response;
    },
    { preconnect: () => undefined },
  );
  const phoneClock = createPhoneClock();
  const client = createFieldSyncClient({
    session,
    app: THIS_APP,
    backendUrl: 'https://server.example.test',
    send,
    onAnswer: (...answered) => {
      phoneClock.answered(...answered);
      clockOfPhone.reached(true);
    },
    onOffline: () => clockOfPhone.reached(false),
  });
  const ownTime = createOwnTime({ session, client });
  const outbox = createOutbox({
    session,
    client,
    onRecorded: ownTime.recorded,
    store,
    createId: () => crypto.randomUUID(),
  });
  const unsent = createUnsentTime({
    session,
    store,
    outbox,
    confirmed: () => clockOfPhone.confirmed(),
  });
  const clockOfPhone = createClock({
    session,
    request: client.request,
    checkAccess: client.checkAccess,
    store,
    outbox,
    unsent,
    phoneClock,
  });
  const reportStore = createReportStore(device);
  const photoStore = createPhotoStore(device);
  const outcomeStore = createOutcomeStore(device);
  const work = createUnsentWork(device, store);
  const leaving = createLeaving({
    session,
    store,
    work,
    checkAccess: client.checkAccess,
    send: outbox.send,
    clock: clockOfPhone,
  });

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
    answers,
    device,
    store,
    session,
    client,
    outbox,
    leaving,
    ownTime,
    reportStore,
    photoStore,
    outcomeStore,
    work,
    unsent,
    clock: clockOfPhone,
    signIn,
    press,
    operationsOf,
  };
}

/** The server's answer to an app below its minimum version, on every address. */
export const tooOld = (): Response => Response.json(UPDATE_REQUIRED, { status: 426 });

/** Lets a pass that needs several turns of the store come to its end. */
export async function quiet(): Promise<void> {
  for (let turn = 0; turn < 50; turn += 1) await settled();
}

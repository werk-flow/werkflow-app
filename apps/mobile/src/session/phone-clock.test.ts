import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { createFieldSyncClient } from '../api/field-sync-client';
import { ANNA, memoryVault, meOf, scriptedAuth, THIS_APP, tokensOf } from './fixtures';
import { createPhoneClock } from './phone-clock';
import { createSession } from './session';
import { createSessionStore } from './session-store';

const SERVER = Date.parse('2026-12-23T08:00:00.000Z');
const HEADER = new Date(SERVER).toUTCString();
const MINUTE = 60_000;
beforeEach(() => void setSystemTime(new Date(SERVER)));
afterEach(() => void setSystemTime());

describe('the phone’s clock against the server’s', () => {
  test('is wrong only past the tolerance, in both directions', () => {
    for (const [off, wrong] of [
      [0, false],
      [5 * MINUTE, false],
      [-5 * MINUTE, false],
      [6 * MINUTE, true],
      [-6 * MINUTE, true],
      [24 * 60 * MINUTE, true],
    ] as const) {
      const clock = createPhoneClock();
      clock.answered(HEADER, SERVER + off, SERVER + off);
      expect([off, clock.isWrong()]).toEqual([off, wrong]);
    }
  });

  test('a slow answer, or a phone that slept over it, is no wrong clock', () => {
    const clock = createPhoneClock();
    clock.answered(HEADER, SERVER - 30 * MINUTE, SERVER + 1000);
    expect(clock.isWrong()).toBe(false);
    clock.answered(HEADER, SERVER - 1000, SERVER + 30 * MINUTE);
    expect(clock.isWrong()).toBe(false);
  });

  test('the next answer after the clock was set right clears it; one without a time says nothing', () => {
    const clock = createPhoneClock();
    let changes = 0;
    clock.subscribe(() => (changes += 1));
    clock.answered(HEADER, SERVER + 60 * MINUTE, SERVER + 60 * MINUTE);
    clock.answered(null, SERVER, SERVER);
    clock.answered('soon', SERVER, SERVER);
    expect(clock.isWrong()).toBe(true);
    clock.answered(HEADER, SERVER, SERVER);
    expect([clock.isWrong(), changes]).toEqual([false, 2]);
  });

  test('every answer of the server tells it, a refusal included', async () => {
    const session = createSession({
      store: createSessionStore(memoryVault().vault),
      auth: scriptedAuth({ signIn: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'anna') }) }).auth,
    });
    const clock = createPhoneClock();
    const date = (offset: number) => ({ headers: { date: new Date(SERVER + offset).toUTCString() } });
    const answers = [
      Response.json({ outcome: 'retry', code: 'unavailable' }, { status: 503, ...date(60 * MINUTE) }),
      Response.json(meOf(ANNA), date(0)),
    ];
    const send = Object.assign(async () => answers.shift() ?? Response.error(), {
      preconnect: () => undefined,
    });
    const client = createFieldSyncClient({
      session,
      app: THIS_APP,
      backendUrl: 'https://server.example.test',
      send,
      onAnswer: clock.answered,
    });
    await session.signIn('anna@example.test', 'x');
    await client.checkAccess();
    expect(clock.isWrong()).toBe(true);
    await client.checkAccess();
    expect(clock.isWrong()).toBe(false);
  });
});

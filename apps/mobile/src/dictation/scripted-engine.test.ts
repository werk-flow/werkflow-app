// check:changed scans apps/mobile/metro.config.js apps/mobile/e2e/scripted-engine.ts apps/mobile/e2e/stand-in-dictation.ts
import { afterAll, beforeEach, expect, jest, mock, test } from 'bun:test';
import { join } from 'node:path';
import { settled } from '../session/fixtures';
import type { DictationEvent } from './engine';
import { createStandInDictation } from '../../e2e/stand-in-dictation';

// Other tests mock the same modules for the whole process. Load the engine in a fresh module registry.
const VARIANT = process.env.PHONE_SCRIPTED_TEST;
if (!VARIANT) {
  const run = (variant: string) => {
    const { exitCode, stderr } = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PHONE_SCRIPTED_TEST: variant },
    });
    return { exitCode, said: stderr.toString() };
  };

  test('only the bundle of the test app holds the scripted speech engine', () => {
    const engine = join(import.meta.dir, 'phone-engine.ts');
    const script = join(import.meta.dir, '../../e2e/scripted-engine.ts');
    // Metro's own resolver needs its whole file map. This asks the app's configuration what it makes of the answer.
    const ask = `
      const { resolver } = require('./metro.config.js');
      const context = {
        originModulePath: '${join(import.meta.dir, 'phone-dictation.ts')}',
        resolveRequest: () => ({ type: 'sourceFile', filePath: '${engine}' }),
      };
      const bundled = {};
      for (const variant of ['', 'development', 'staging', 'production', 'test']) {
        process.env.APP_VARIANT = variant;
        bundled[variant] = resolver.resolveRequest(context, './phone-engine', 'ios').filePath;
      }
      console.log(JSON.stringify(bundled));`;
    const { stdout, stderr } = Bun.spawnSync([process.execPath, '-e', ask], {
      cwd: join(import.meta.dir, '../..'),
    });
    expect(JSON.parse(stdout.toString() || 'null'), stderr.toString()).toEqual({
      '': engine,
      development: engine,
      staging: engine,
      production: engine,
      test: script,
    });
  });

  test('the script plays through the app’s own rules, and without one the phone answers', () => {
    const { exitCode, said } = run('test');
    expect(exitCode, said).toBe(0);
  });

  test('another app refuses to load it', () => {
    expect(run('staging').said).toContain('Only the test app may script its speech engine.');
  });
} else {
  const calls: string[] = [];
  let hear: (event: DictationEvent) => void = () => {};
  const called = (name: string) => async (attempt?: number) => void calls.push(`${name} ${attempt ?? ''}`);
  const phone = {
    addListener: (_name: string, listener: typeof hear) => (hear = listener),
    state: mock(async () => ({ model: 'unsupported' })),
    permission: async () => ({ granted: true, canAskAgain: true }),
    askPermission: async () => ({ granted: false, canAskAgain: false }),
    install: called('install'),
    start: called('start'),
    finish: called('finish'),
    cancel: called('cancel'),
  };
  mock.module('expo', () => ({ requireNativeModule: () => phone }));
  mock.module('@/embedded-variant', () => ({ EMBEDDED_VARIANT: VARIANT }));
  let answer = createStandInDictation();
  const script = (query: string) => answer(new URLSearchParams(query));
  const { fetch } = globalThis;
  let connected = true;
  let slow: Promise<void> | undefined;
  const read = async () => {
    await slow;
    if (!connected) throw new Error('disconnected');
    return Response.json(script(''));
  };
  globalThis.fetch = Object.assign(read, { preconnect: fetch.preconnect });
  afterAll(() => {
    globalThis.fetch = fetch;
  });
  const { phoneDictation } = await import('../../e2e/scripted-engine');

  test('the phone’s speech service wakes with the app, before anyone asks for it', () => {
    expect(phone.state).toHaveBeenCalledTimes(1);
  });

  /** The events of one attempt, and what waits for the next of a type. */
  const attempt = () => {
    const events: DictationEvent[] = [];
    let arrived = Promise.withResolvers<void>();
    const running = phoneDictation.start((event) => {
      events.push(event);
      arrived.resolve();
    });
    const until = async (type: DictationEvent['type']) => {
      while (events.at(-1)?.type !== type) {
        await arrived.promise;
        arrived = Promise.withResolvers();
      }
      return events.at(-1);
    };
    return { events, until, ...running };
  };
  beforeEach(() => {
    calls.length = 0;
    answer = createStandInDictation();
  });

  test('without a script the phone’s own module takes every call and tells every event', async () => {
    expect(await phoneDictation.state()).toEqual({ model: 'unsupported' });
    await phoneDictation.install();
    const { events, finish, cancel } = attempt();
    await settled();
    hear({ attempt: 1, type: 'listening' });
    finish();
    cancel();
    await settled();
    expect(events).toEqual([{ attempt: 1, type: 'listening' }]);
    expect(calls).toEqual(['install ', 'start 1', 'finish 1', 'cancel 1']);
  });

  test('the last words come only after the person ended the dictation, and each step waits for the flow', async () => {
    script('words=Ven');
    const { events, until, finish } = attempt();
    expect(await until('interim')).toMatchObject({ text: 'Ven' });
    script('until=listening&words=Ventil');
    while (events.length < 4) await until('interim').then(settled);
    expect(events.map(({ type }) => type)).toEqual(['listening', 'interim', 'listening', 'interim']);
    finish();
    await until('processing');
    script('words=Ventil klemmt');
    expect(await until('final')).toMatchObject({ text: 'Ventil klemmt' });
    expect(calls).toEqual([]);
  });

  test('an end that comes while the script is still being read counts for the phone too', async () => {
    attempt().cancel();
    await settled();
    expect(calls).toEqual([]);
    const { finish, cancel } = attempt();
    finish();
    await settled();
    expect(calls.map((call) => call.split(' ')[0])).toEqual(['start', 'finish']);
    cancel();
    await settled();
  });

  test('a scripted fault ends the attempt with its reason', async () => {
    script('fault=dictationOff');
    expect(await attempt().until('error')).toMatchObject({ reason: 'dictationOff' });
    // An iPhone before iOS 26, which finds out only now that German is missing.
    script('model=unclear&fault=modelMissing');
    expect(await phoneDictation.state()).toEqual({ model: 'unclear', reason: 'capabilityOnly' });
    expect(await attempt().until('error')).toMatchObject({ reason: 'modelMissing' });
  });

  test('a stand-in that stops answering ends the attempt', async () => {
    script('until=listening');
    const { until } = attempt();
    await until('listening');
    connected = false;
    try {
      expect(await until('error')).toMatchObject({ reason: 'failed' });
      expect(await phoneDictation.state()).toEqual({ model: 'error' });
    } finally {
      connected = true;
    }
  });

  test('a simulator that is slow to read the script does not use up the app’s wait for the phone', async () => {
    script('model=missing');
    const { promise, resolve } = Promise.withResolvers<void>();
    slow = promise;
    jest.useFakeTimers();
    try {
      const state = phoneDictation.state();
      await settled();
      jest.advanceTimersByTime(60_000);
      resolve();
      expect(await state).toEqual({ model: 'missing' });
    } finally {
      jest.useRealTimers();
      slow = undefined;
    }
  });

  test('two questions at once each get the answer to their own read', async () => {
    script('model=installed');
    const lost = Promise.withResolvers<void>();
    slow = lost.promise;
    const failing = phoneDictation.state();
    slow = undefined;
    const answered = phoneDictation.state();
    lost.reject(new Error('disconnected'));
    expect(await Promise.all([failing, answered])).toEqual([{ model: 'error' }, { model: 'installed' }]);
  });

  test('a start waits before the microphone, and a download until German is there', async () => {
    script('until=starting&model=missing');
    const order: string[] = [];
    const permission = phoneDictation.permission().then(() => order.push('permission'));
    const installed = phoneDictation.install().then(({ state }) => order.push(state.model));
    await settled();
    expect(order).toEqual([]);
    script('model=missing');
    await permission;
    script('model=installed');
    await installed;
    expect(order).toEqual(['permission', 'installed']);
    script('model=error');
    expect(await phoneDictation.install()).toEqual({ failed: false, state: { model: 'error' } });
    expect(calls).toEqual([]);
  });
}

import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import {
  canDictate,
  canInstall,
  dictationEngine,
  type Attempt,
  type DictationEvent,
  type NativeDictation,
} from './engine';

/** The phone's side as a script: it keeps what the app asked for and sends what a test tells it to. */
function phone() {
  const calls: string[] = [];
  let send: (event: DictationEvent) => void = () => {};
  const answers = {
    state: (): Promise<unknown> => Promise.resolve({ model: 'installed' }),
    install: (): Promise<void> => Promise.resolve(),
    start: (): Promise<void> => Promise.resolve(),
    finish: (): Promise<void> => Promise.resolve(),
  };
  const native: NativeDictation = {
    addListener: (_, listener) => {
      send = listener;
    },
    state: () => (calls.push('state'), answers.state()),
    install: () => (calls.push('install'), answers.install()),
    permission: () => Promise.resolve({ granted: false, canAskAgain: true }),
    askPermission: () => Promise.resolve({ granted: false, canAskAgain: false }),
    start: (attempt) => (calls.push(`start ${attempt}`), answers.start()),
    finish: (attempt) => (calls.push(`finish ${attempt}`), answers.finish()),
    cancel: async (attempt) => void calls.push(`cancel ${attempt}`),
  };
  return { calls, answers, send: (event: DictationEvent) => send(event), engine: dictationEngine(native) };
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

test('only an installed or an unclear model admits a dictation, and only a missing one can be installed', () => {
  expect(canDictate({ model: 'installed' })).toBe(true);
  expect(canDictate({ model: 'unclear', reason: 'capabilityOnly' })).toBe(true);
  for (const model of ['missing', 'downloading', 'unsupported', 'error'] as const)
    expect(canDictate({ model }), model).toBe(false);

  expect(canInstall({ model: 'missing' })).toBe(true);
  expect(canInstall({ model: 'unclear', reason: 'notAssignedToApp' })).toBe(true);
  expect(canInstall({ model: 'unclear', reason: 'capabilityOnly' })).toBe(false);
  for (const model of ['installed', 'downloading', 'unsupported', 'error'] as const)
    expect(canInstall({ model }), model).toBe(false);
});

test('every state check asks the phone again and keeps the reason of an unclear answer', async () => {
  const { calls, answers, engine } = phone();
  expect(await engine.state()).toEqual({ model: 'installed' });
  answers.state = () => Promise.resolve({ model: 'unclear', reason: 'statusDisagrees' });
  expect(await engine.state()).toEqual({ model: 'unclear', reason: 'statusDisagrees' });
  expect(calls).toEqual(['state', 'state']);
});

test('a failed, unknown or silent state check is an error within five seconds and can be repeated', async () => {
  const { answers, engine } = phone();
  answers.state = () => Promise.reject(new Error('service died'));
  expect(await engine.state()).toEqual({ model: 'error' });
  for (const answer of ['installed', { model: 'ready' }, { model: 'unclear' }, null]) {
    answers.state = () => Promise.resolve(answer);
    expect(await engine.state(), JSON.stringify(answer)).toEqual({ model: 'error' });
  }
  answers.state = () => new Promise(() => {});
  const silent = engine.state();
  jest.advanceTimersByTime(5_000);
  expect(await silent).toEqual({ model: 'error' });
  answers.state = () => Promise.resolve({ model: 'installed' });
  expect(await engine.state()).toEqual({ model: 'installed' });
});

test('an install says only what a fresh state check says, whatever the phone reported', async () => {
  const { calls, answers, engine } = phone();
  answers.state = () => Promise.resolve({ model: 'downloading' });
  expect(await engine.install()).toEqual({ failed: false, state: { model: 'downloading' } });
  answers.install = () => Promise.reject(new Error('no network'));
  answers.state = () => Promise.resolve({ model: 'missing' });
  expect(await engine.install()).toEqual({ failed: true, state: { model: 'missing' } });
  expect(calls).toEqual(['install', 'state', 'install', 'state']);
});

test('neither a state check nor a dictation installs a model', async () => {
  const { calls, answers, engine } = phone();
  answers.state = () => Promise.resolve({ model: 'missing' });
  await engine.state();
  engine.start(() => {});
  expect(calls).toEqual(['state', 'start 1']);
});

test('the permission tells a phone that still asks from one that needs the settings', async () => {
  const { engine } = phone();
  expect(await engine.permission()).toBe('askable');
  expect(await engine.askPermission()).toBe('blocked');
});

test('an attempt passes on its own events in order and ends with its first final', () => {
  const { calls, send, engine } = phone();
  const got: DictationEvent[] = [];
  const attempt = engine.start((event) => got.push(event));
  const events: DictationEvent[] = [
    { type: 'listening', attempt: 1 },
    { type: 'interim', attempt: 1, text: 'Zwei Dicht' },
    { type: 'processing', attempt: 1 },
    { type: 'final', attempt: 1, text: 'Zwei Dichtungen' },
  ];
  for (const event of events) send(event);
  send({ type: 'final', attempt: 1, text: 'Zwei Dichtungen' });
  send({ type: 'error', attempt: 1, reason: 'failed', code: 'late' });
  expect(got).toEqual(events);
  attempt.finish();
  attempt.cancel();
  expect(calls).toEqual(['start 1']);
});

test('nothing of a cancelled attempt reaches it or the next one', () => {
  const { calls, send, engine } = phone();
  const first: DictationEvent[] = [];
  const second: DictationEvent[] = [];
  const old = engine.start((event) => first.push(event));
  old.cancel();
  old.cancel();
  // The phone never says that the first attempt ended.
  const next = engine.start((event) => second.push(event));
  send({ type: 'final', attempt: 1, text: 'alt' });
  send({ type: 'error', attempt: 1, reason: 'failed', code: '5' });
  old.finish();
  old.cancel();
  send({ type: 'final', attempt: 2, text: 'neu' });
  next.finish();
  expect(first).toEqual([]);
  expect(second).toEqual([{ type: 'final', attempt: 2, text: 'neu' }]);
  expect(calls).toEqual(['start 1', 'cancel 1', 'start 2']);
});

test('a second dictation interrupts the first and tells it so', () => {
  const { calls, engine } = phone();
  const first: DictationEvent[] = [];
  engine.start((event) => first.push(event));
  engine.start(() => {});
  expect(first).toEqual([{ type: 'error', attempt: 1, reason: 'interrupted', code: 'replaced' }]);
  expect(calls).toEqual(['start 1', 'cancel 1', 'start 2']);
});

test('a receiver that starts again when it is interrupted leaves no attempt without an end', () => {
  const { calls, send, engine } = phone();
  const got: DictationEvent[] = [];
  const receive = (event: DictationEvent) => void got.push(event);
  engine.start((event) => {
    receive(event);
    engine.start(receive);
  });
  engine.start(receive);
  send({ type: 'final', attempt: 3, text: 'neu' });
  expect(got).toEqual([
    { type: 'error', attempt: 1, reason: 'interrupted', code: 'replaced' },
    { type: 'error', attempt: 2, reason: 'interrupted', code: 'replaced' },
    { type: 'final', attempt: 3, text: 'neu' },
  ]);
  expect(calls).toEqual(['start 1', 'cancel 1', 'start 2', 'cancel 2', 'start 3']);
});

test('a phone that stays silent after the microphone is off ends the attempt after ten seconds', () => {
  for (const [ends, turnOff] of [
    ['by the person', (attempt: Attempt) => attempt.finish()],
    [
      'by the phone',
      (_: Attempt, send: (event: DictationEvent) => void) => send({ type: 'processing', attempt: 1 }),
    ],
  ] as const) {
    const { calls, send, engine } = phone();
    const got: DictationEvent[] = [];
    turnOff(
      engine.start((event) => got.push(event)),
      send,
    );
    jest.advanceTimersByTime(9_000);
    send({ type: 'interim', attempt: 1, text: 'Zwei' });
    jest.advanceTimersByTime(9_999);
    expect(got.at(-1), ends).toEqual({ type: 'interim', attempt: 1, text: 'Zwei' });
    jest.advanceTimersByTime(1);
    send({ type: 'final', attempt: 1, text: 'zu spät' });
    expect(got.at(-1), ends).toEqual({ type: 'error', attempt: 1, reason: 'failed', code: 'silent' });
    expect(calls.at(-1), ends).toBe('cancel 1');
  }
});

test('a phone that never says it listens ends the attempt after ten seconds', () => {
  const { calls, send, engine } = phone();
  const got: DictationEvent[] = [];
  engine.start((event) => got.push(event));
  jest.advanceTimersByTime(9_999);
  expect(got).toEqual([]);
  jest.advanceTimersByTime(1);
  send({ type: 'listening', attempt: 1 });
  expect(got).toEqual([{ type: 'error', attempt: 1, reason: 'failed', code: 'silent' }]);
  expect(calls).toEqual(['start 1', 'cancel 1']);
});

test('an attempt that ended keeps no timer', () => {
  for (const [ends, end] of [
    ['final', (_, send) => send({ type: 'final', attempt: 1, text: 'fertig' })],
    ['error', (_, send) => send({ type: 'error', attempt: 1, reason: 'failed', code: '5' })],
    ['cancelled', (attempt) => attempt.cancel()],
  ] satisfies [string, (attempt: Attempt, send: (event: DictationEvent) => void) => void][]) {
    const { send, engine } = phone();
    const attempt = engine.start(() => {});
    attempt.finish();
    end(attempt, send);
    expect(jest.getTimerCount(), ends).toBe(0);
  }
  const { send, engine } = phone();
  engine.start(() => {}).finish();
  engine.start(() => {});
  send({ type: 'listening', attempt: 2 });
  expect(jest.getTimerCount(), 'replaced').toBe(0);
});

test('the wait for the last words ends with its attempt and never starts while the microphone is on', () => {
  const { calls, send, engine } = phone();
  const got: DictationEvent[] = [];
  const receive = (event: DictationEvent) => void got.push(event);
  engine.start(receive).finish();
  send({ type: 'final', attempt: 1, text: 'fertig' });
  const dropped = engine.start(receive);
  dropped.finish();
  dropped.cancel();
  engine.start(receive).finish();
  engine.start(receive);
  send({ type: 'listening', attempt: 4 });
  const before = [...calls];
  jest.advanceTimersByTime(600_000);
  expect(calls).toEqual(before);
  expect(got.at(-1)).toEqual({ type: 'listening', attempt: 4 });
});

test('a finish that the phone refuses still releases the microphone', async () => {
  const { calls, answers, engine } = phone();
  const got: DictationEvent[] = [];
  answers.finish = () => Promise.reject(new Error('service died'));
  engine.start((event) => got.push(event)).finish();
  await Promise.resolve();
  await Promise.resolve();
  expect(got).toEqual([{ type: 'error', attempt: 1, reason: 'failed', code: 'finish' }]);
  expect(calls).toEqual(['start 1', 'finish 1', 'cancel 1']);
});

test('a start that the phone refuses ends its own attempt only', async () => {
  const { answers, engine } = phone();
  const first: DictationEvent[] = [];
  const second: DictationEvent[] = [];
  answers.start = () => Promise.reject(new Error('module gone'));
  const old = engine.start((event) => first.push(event));
  old.cancel();
  engine.start((event) => second.push(event));
  await Promise.resolve();
  await Promise.resolve();
  expect(first).toEqual([]);
  expect(second).toEqual([{ type: 'error', attempt: 2, reason: 'failed', code: 'start' }]);
});

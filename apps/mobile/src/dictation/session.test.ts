import { afterEach, beforeEach, expect, jest, mock, test } from 'bun:test';
import type { Insertion, Place } from '../text-insertion';
import { settled } from '../session/fixtures';
import type { DictationEngine, DictationError, DictationEvent, ModelState } from './engine';
import { dictationSession, type DictationField } from './session';

type Permission = Awaited<ReturnType<DictationEngine['permission']>>;
const HOLD_MS = 300;
/** From here on a finger that is still down is no scroll. */
const STAYS_MS = 400;

type Heard =
  | { type: 'listening' | 'processing' }
  | { type: 'interim' | 'final'; text: string }
  | { type: 'error'; reason: DictationError; code: string };

/** The phone as a script: what it answers, what the app asked of it, and what it says to each attempt. */
function phone() {
  const calls: string[] = [];
  const receivers: ((event: DictationEvent) => void)[] = [];
  let changed: (state: 'active' | 'background') => void = () => {};
  const answers = {
    permission: async (): Promise<Permission> => 'granted',
    ask: async (): Promise<Permission> => 'granted',
    state: async (): Promise<ModelState> => ({ model: 'installed' }),
    install: async (): Promise<{ failed: boolean; state: ModelState }> => ({
      failed: false,
      state: { model: 'installed' },
    }),
    place: async (): Promise<Omit<Place, 'tag'> | null> => ({ text: '', start: 0, end: 0 }),
    insert: async (words: string): Promise<Insertion> => (void words, { outcome: 'inserted' }),
    active: true,
  };
  const session = dictationSession({
    engine: {
      permission: () => answers.permission(),
      askPermission: () => (calls.push('ask'), answers.ask()),
      state: () => (calls.push('state'), answers.state()),
      install: () => (calls.push('install'), answers.install()),
      start(receive) {
        const attempt = receivers.push(receive);
        calls.push(`start ${attempt}`);
        return {
          finish: () => void calls.push(`finish ${attempt}`),
          cancel: () => void calls.push(`cancel ${attempt}`),
        };
      },
    },
    notePlace: async () => {
      calls.push('note');
      const place = await answers.place();
      return place && { tag: 1, ...place };
    },
    insertWords: (_place, words, limit) => {
      calls.push(`insert ${JSON.stringify(words)}${limit === undefined ? '' : ` up to ${limit}`}`);
      return answers.insert(words);
    },
    app: { isActive: () => answers.active, onChange: (listener) => void (changed = listener) },
  });
  return {
    calls,
    answers,
    session,
    /** Attempts count from 1, in the order they started. */
    say: (attempt: number, event: Heard) => receivers[attempt - 1]?.({ ...event, attempt }),
    comeBack: () => {
      answers.active = true;
      changed('active');
    },
    goAway: () => {
      answers.active = false;
      changed('background');
    },
  };
}
const fieldOf = (limit?: number): DictationField => ({ current: { input: { current: null }, limit } });
type Phone = ReturnType<typeof phone>;
/** A tap that already listens. */
async function listening(on: Phone, field: DictationField, attempt = 1) {
  on.session.tap(field);
  await settled();
  on.say(attempt, { type: 'listening' });
}
const refusal = (reason: Extract<Insertion, { outcome: 'refused' }>['reason']) => async (words: string) =>
  ({ outcome: 'refused', reason, words }) as const;

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

test('the button answers before the phone does, and says that it listens only when the phone says so', async () => {
  const on = phone();
  const field = fieldOf();
  const changed = mock();
  on.session.subscribe(changed);
  on.session.press(field);
  expect(on.session.row(field)).toEqual({ at: 'starting' });
  expect(changed).toHaveBeenCalledTimes(1);
  await settled();
  expect(on.calls).toContain('start 1');
  expect(on.session.row(field)).toEqual({ at: 'starting' });
  on.say(1, { type: 'listening' });
  expect(on.session.row(field)).toEqual({ at: 'listening', heard: '' });
});

test('the model is read on the first touch, not before, and not again once it is usable', async () => {
  const on = phone();
  const field = fieldOf();
  expect(on.calls).toEqual([]);
  await listening(on, field);
  on.say(1, { type: 'error', reason: 'nothingHeard', code: '' });
  await listening(on, field, 2);
  expect(on.calls.filter((call) => call === 'state')).toHaveLength(1);
});

test('a touch shorter than 300 ms goes on until the next tap, a longer one ends when it is let go', async () => {
  const on = phone();
  const field = fieldOf();
  on.session.press(field);
  await settled();
  on.session.release(field, HOLD_MS - 1);
  on.say(1, { type: 'listening' });
  expect(on.calls.at(-1)).toBe('start 1');
  on.session.press(field);
  expect(on.calls.at(-1)).toBe('start 1');
  on.session.release(field, 2_000);
  expect(on.calls.at(-1)).toBe('finish 1');
  expect(on.session.row(field)).toEqual({ at: 'finishing', heard: '' });
  on.say(1, { type: 'final', text: 'Ventil' });
  await settled();

  on.session.press(field);
  await settled();
  on.session.release(field, HOLD_MS);
  expect(on.calls.at(-1)).toBe('finish 2');
});

test('a scroll that takes the touch cancels before 300 ms and ends the dictation after', async () => {
  const on = phone();
  const field = fieldOf();
  on.session.press(field);
  await settled();
  on.session.taken(field, HOLD_MS - 1);
  expect(on.calls.at(-1)).toBe('cancel 1');
  expect(on.session.row(field)).toBeUndefined();
  on.session.press(field);
  await settled();
  on.session.taken(field, HOLD_MS);
  expect(on.calls.at(-1)).toBe('finish 2');
});

test('a scroll over the button of a running dictation leaves it running', async () => {
  const on = phone();
  const field = fieldOf();
  await listening(on, field);
  on.session.press(field);
  on.session.taken(field, HOLD_MS - 1);
  expect(on.session.row(field)).toEqual({ at: 'listening', heard: '' });
  on.session.tap(field);
  expect(on.calls.at(-1)).toBe('finish 1');
});

test('a hold on the button of a running dictation ends it, also when the finger slides off', async () => {
  const on = phone();
  const field = fieldOf();
  await listening(on, field);
  on.session.press(field);
  on.session.taken(field, HOLD_MS);
  expect(on.calls.at(-1)).toBe('finish 1');
});

test('a scroll gets no message, however fast the phone answers', async () => {
  const on = phone();
  const field = fieldOf();
  const broken = () => Promise.reject(new Error('module gone'));
  const cases: [string, () => void][] = [
    ['blocked', () => (on.answers.permission = async () => 'blocked')],
    ['unsupported', () => (on.answers.state = async () => ({ model: 'unsupported' }))],
    ['missing', () => (on.answers.state = async () => ({ model: 'missing' }))],
    ['broken', () => (on.answers.state = broken)],
  ];
  for (const [name, answer] of cases) {
    on.answers.permission = async () => 'granted';
    answer();
    on.session.press(field);
    await settled();
    expect(on.session.row(field), name).toEqual({ at: 'starting' });
    on.session.taken(field, 120);
    await settled();
    expect(on.session.row(field), name).toBeUndefined();
  }
  on.answers.state = async () => ({ model: 'installed' });
  on.session.press(field);
  await settled();
  on.say(1, { type: 'error', reason: 'failed', code: '' });
  await settled();
  on.session.taken(field, 120);
  await settled();
  expect(on.session.row(field)).toBeUndefined();
});

test('a scroll keeps the words out, also when they are final before it takes the touch', async () => {
  const on = phone();
  const field = fieldOf();
  on.session.press(field);
  await settled();
  on.say(1, { type: 'final', text: 'Ventil' });
  await settled();
  expect(on.calls.join()).not.toContain('insert');
  on.session.taken(field, 120);
  await settled();
  expect(on.calls.join()).not.toContain('insert');
  expect(on.session.row(field)).toBeUndefined();

  // The same words of a finger that stays, or was lifted as a tap, enter.
  for (const attempt of [2, 3]) {
    on.calls.length = 0;
    on.session.press(field);
    await settled();
    on.say(attempt, { type: 'final', text: 'Ventil' });
    if (attempt === 2) jest.advanceTimersByTime(STAYS_MS);
    else on.session.release(field, 120);
    await settled();
    expect(on.calls.at(-1)).toBe('insert "Ventil"');
    on.session.release(field, HOLD_MS);
  }
});

test('a tap that ends it before the phone could listen asks for nothing and starts nothing', async () => {
  for (const permission of ['askable', 'granted'] as const) {
    const on = phone();
    const field = fieldOf();
    const state = Promise.withResolvers<ModelState>();
    on.answers.permission = async () => permission;
    on.answers.state = () => state.promise;
    on.session.tap(field);
    await settled();
    // A scroll over the button is no such tap.
    on.session.press(field);
    on.session.taken(field, HOLD_MS - 1);
    expect(on.session.row(field)).toEqual({ at: 'starting' });
    on.session.tap(field);
    expect(on.session.row(field)).toEqual({ at: 'nothingHeard' });
    state.resolve({ model: 'installed' });
    await settled();
    expect(on.calls, permission).toEqual(['state']);
    expect(on.session.row(field)).toEqual({ at: 'nothingHeard' });
  }
});

test('a scroll that begins on another microphone leaves the running dictation alone', async () => {
  const on = phone();
  const [first, second] = [fieldOf(), fieldOf()];
  await listening(on, first);
  on.session.press(second);
  await settled();
  on.session.taken(second, 120);
  jest.advanceTimersByTime(STAYS_MS);
  await settled();
  expect(on.session.row(second)).toBeUndefined();
  on.say(1, { type: 'final', text: 'Ventil' });
  await settled();
  expect(on.calls).toEqual(['state', 'note', 'start 1', 'insert "Ventil"']);
});

test('a scroll that a busy app hears of late asks for nothing and takes nothing over', async () => {
  const on = phone();
  const [first, second] = [fieldOf(), fieldOf()];
  await listening(on, first);
  on.session.press(second);
  jest.advanceTimersByTime(HOLD_MS + 50);
  await settled();
  on.session.taken(second, HOLD_MS - 1);
  await settled();
  expect(on.session.row(first)).toMatchObject({ at: 'listening' });
  expect(on.calls.at(-1)).toBe('start 1');

  const asked = phone();
  asked.answers.permission = async () => 'askable';
  asked.session.press(first);
  await settled();
  jest.advanceTimersByTime(HOLD_MS + 50);
  await settled();
  asked.session.taken(first, HOLD_MS - 1);
  await settled();
  expect(asked.calls).toEqual(['state']);
});

test('after a scroll the field says again what it said before, and a download still ends in its row', async () => {
  const on = phone();
  const [field, other] = [fieldOf(), fieldOf()];
  const loaded = Promise.withResolvers<{ failed: boolean; state: ModelState }>();
  on.answers.install = () => loaded.promise;
  on.answers.state = async () => ({ model: 'missing' });
  on.session.tap(other);
  await settled();
  on.session.press(other);
  on.session.taken(other, 120);
  expect(on.session.row(other)).toEqual({ at: 'modelMissing' });

  // The same while another field listens.
  on.answers.state = async () => ({ model: 'installed' });
  await listening(on, field);
  on.session.press(other);
  on.session.taken(other, 120);
  expect(on.session.row(other)).toEqual({ at: 'modelMissing' });
  on.session.cancel(field);

  on.session.download(field);
  on.session.press(field);
  on.session.taken(field, 120);
  expect(on.session.row(field)).toEqual({ at: 'downloading' });
  on.session.press(field);
  // It ends while the finger is down.
  loaded.resolve({ failed: true, state: { model: 'missing' } });
  await settled();
  on.session.taken(field, 120);
  await settled();
  expect(on.session.row(field)).toEqual({ at: 'downloadFailed' });
});

test('a field stops saying that German is loading once another field finds it installed', async () => {
  const on = phone();
  const [field, other] = [fieldOf(), fieldOf()];
  on.answers.install = async () => ({ failed: false, state: { model: 'downloading' } });
  on.session.download(field);
  await settled();
  expect(on.session.row(field)).toEqual({ at: 'downloading' });
  await listening(on, other);
  expect(on.session.row(other)).toMatchObject({ at: 'listening' });
  expect(on.session.row(field)).toBeUndefined();
});

test('a finger that stays on another microphone takes over once it is no scroll', async () => {
  const on = phone();
  const [first, second] = [fieldOf(), fieldOf()];
  await listening(on, first);
  on.session.press(second);
  expect(on.session.row(second)).toEqual({ at: 'starting' });
  jest.advanceTimersByTime(STAYS_MS);
  await settled();
  expect(on.session.row(first)).toBeUndefined();
  expect(on.calls.slice(3)).toEqual(['cancel 1', 'note', 'start 2']);
  on.session.release(second, 2_000);
  expect(on.calls.at(-1)).toBe('finish 2');
});

test('a field that closes under the finger does not take over', async () => {
  const on = phone();
  const [first, second] = [fieldOf(), fieldOf()];
  await listening(on, first);
  on.session.press(second);
  on.session.leave(second);
  jest.advanceTimersByTime(STAYS_MS);
  await settled();
  expect(on.calls.at(-1)).toBe('start 1');
  expect(on.session.row(first)).toMatchObject({ at: 'listening' });
});

test('a dictation that has not started when the app goes into the background never starts', async () => {
  const on = phone();
  const field = fieldOf();
  const state = Promise.withResolvers<ModelState>();
  on.answers.state = () => state.promise;
  on.session.tap(field);
  await settled();
  on.goAway();
  expect(on.session.row(field)).toEqual({ at: 'interrupted' });
  on.comeBack();
  state.resolve({ model: 'installed' });
  await settled();
  expect(on.calls).toEqual(['state']);

  // A finger that was about to take over does not either.
  const other = fieldOf();
  await listening(on, field);
  on.session.press(other);
  on.goAway();
  // The engine itself says how a running attempt ends.
  expect(on.session.row(field)).toEqual({ at: 'listening', heard: '' });
  on.comeBack();
  jest.advanceTimersByTime(STAYS_MS);
  await settled();
  expect(on.calls.at(-1)).toBe('start 1');
});

test('a finger that stays down hears what is wrong once it is no scroll any more', async () => {
  const on = phone();
  const field = fieldOf();
  on.answers.permission = async () => 'blocked';
  on.session.press(field);
  await settled();
  jest.advanceTimersByTime(STAYS_MS);
  await settled();
  expect(on.session.row(field)).toEqual({ at: 'blocked' });
});

test('a touch let go before the phone could listen says that nothing was heard and starts nothing', async () => {
  const on = phone();
  const field = fieldOf();
  on.session.press(field);
  on.session.release(field, HOLD_MS);
  await settled();
  expect(on.session.row(field)).toEqual({ at: 'nothingHeard' });
  expect(on.calls).toEqual(['state']);
});

test('the preview follows the phone and never enters the field', async () => {
  const on = phone();
  const field = fieldOf();
  await listening(on, field);
  on.say(1, { type: 'interim', text: 'Zwei Dicht' });
  on.say(1, { type: 'interim', text: 'Zwei Dichtungen' });
  expect(on.session.row(field)).toEqual({ at: 'listening', heard: 'Zwei Dichtungen' });
  on.say(1, { type: 'processing' });
  on.say(1, { type: 'interim', text: 'Zwei Dichtungen neu' });
  expect(on.session.row(field)).toEqual({ at: 'finishing', heard: 'Zwei Dichtungen neu' });
  // The phone can say that it listens after the person already ended it.
  on.say(1, { type: 'listening' });
  expect(on.session.row(field)).toMatchObject({ at: 'finishing' });
  expect(on.calls.join()).not.toContain('insert');
});

test('the final words enter once, at the place noted at the start, with the limit of that moment', async () => {
  const on = phone();
  const field = fieldOf(100);
  await listening(on, field);
  expect(on.calls.filter((call) => call === 'note')).toHaveLength(1);
  field.current = { input: { current: null }, limit: 40 };
  on.say(1, { type: 'final', text: 'Zwei Dichtungen' });
  await settled();
  expect(on.calls.filter((call) => call.startsWith('insert'))).toEqual(['insert "Zwei Dichtungen" up to 40']);
  expect(on.calls.filter((call) => call === 'note')).toHaveLength(1);
  expect(on.session.row(field)).toBeUndefined();
});

test.each([
  ['', '', '', '"Ventil"'],
  ['Alt', '', '', '" Ventil"'],
  ['Alt ', '', '', '"Ventil"'],
  ['Alt\n', '', '', '"Ventil"'],
  ['', '', 'neu', '"Ventil "'],
  ['', '', ' neu', '"Ventil"'],
  ['', '', '. Neu', '"Ventil"'],
  ['', '', '\nNeu', '"Ventil"'],
  ['Alt', '', 'über', '" Ventil "'],
  ['Alt', '', '3 Stück', '" Ventil "'],
  ['Alt 🔧', '', '', '" Ventil"'],
  // The selection itself goes, so only what stands around it counts.
  ['Alt ', 'weg', ' neu', '"Ventil"'],
])(
  'between „%s“, the selection „%s“ and „%s“ the phone inserts %s',
  async (before, selected, after, sent) => {
    const on = phone();
    const field = fieldOf();
    const start = before.length;
    on.answers.place = async () => ({ text: before + selected + after, start, end: start + selected.length });
    await listening(on, field);
    on.say(1, { type: 'final', text: 'Ventil' });
    await settled();
    expect(on.calls.at(-1)).toBe(`insert ${sent}`);
  },
);

test('words that bring their own spaces get no second one', async () => {
  const on = phone();
  on.answers.place = async () => ({ text: 'altneu', start: 3, end: 3 });
  await listening(on, fieldOf());
  on.say(1, { type: 'final', text: ' Tür ' });
  await settled();
  expect(on.calls.at(-1)).toBe('insert " Tür "');
});

test('no words are no insertion', async () => {
  const on = phone();
  const field = fieldOf();
  await listening(on, field);
  on.say(1, { type: 'final', text: ' ' });
  await settled();
  expect(on.session.row(field)).toEqual({ at: 'nothingHeard' });
  expect(on.calls.join()).not.toContain('insert');
});

test('only a touch that is meant asks for the microphone, and a yes starts as if tapped', async () => {
  const on = phone();
  const field = fieldOf();
  const question = Promise.withResolvers<Permission>();
  on.answers.permission = async () => 'askable';
  on.answers.ask = () => question.promise;
  on.session.press(field);
  await settled();
  expect(on.calls).not.toContain('ask');
  on.session.taken(field, 80);
  await settled();
  jest.advanceTimersByTime(STAYS_MS);
  await settled();
  expect(on.calls).not.toContain('ask');

  // Held: the question comes while the finger is still down, and takes the touch away.
  on.session.press(field);
  await settled();
  jest.advanceTimersByTime(STAYS_MS);
  await settled();
  expect(on.calls).toContain('ask');
  expect(on.session.row(field)).toEqual({ at: 'asking' });
  // Android puts the app into the background for its question.
  on.goAway();
  question.resolve('granted');
  await settled();
  expect(on.calls.join()).not.toContain('start');
  on.comeBack();
  await settled();
  on.say(1, { type: 'listening' });
  on.session.taken(field, 900);
  expect(on.session.row(field)).toEqual({ at: 'listening', heard: '' });
  expect(on.calls.join()).not.toContain('finish');
});

test('a hold let go before the question came still asks, and a yes starts as if tapped', async () => {
  const on = phone();
  const field = fieldOf();
  on.answers.permission = async () => 'askable';
  on.session.press(field);
  on.session.release(field, HOLD_MS);
  await settled();
  expect(on.calls.slice(1)).toEqual(['ask', 'note', 'start 1']);
});

test.each([
  ['askable', 'refused'],
  ['blocked', 'blocked'],
] as const)('after a no that leaves it %s the field says so and nothing starts', async (answer, at) => {
  const on = phone();
  const field = fieldOf();
  on.answers.permission = async () => 'askable';
  on.answers.ask = async () => answer;
  on.session.tap(field);
  await settled();
  expect(on.session.row(field)).toEqual({ at });
  expect(on.calls.join()).not.toContain('start');
});

test('a blocked microphone is never asked for, and is read again when the person comes back', async () => {
  const on = phone();
  const field = fieldOf();
  on.answers.permission = async () => 'blocked';
  on.session.tap(field);
  await settled();
  expect(on.session.row(field)).toEqual({ at: 'blocked' });
  on.comeBack();
  await settled();
  expect(on.session.row(field)).toEqual({ at: 'blocked' });
  on.answers.permission = async () => 'granted';
  on.comeBack();
  await settled();
  expect(on.session.row(field)).toBeUndefined();
  expect(on.calls).not.toContain('ask');
  expect(on.calls.join()).not.toContain('start');
});

test('an answer about the permission that comes too late leaves a newer attempt alone', async () => {
  const on = phone();
  const field = fieldOf();
  on.answers.permission = async () => 'blocked';
  on.session.tap(field);
  await settled();
  const late = Promise.withResolvers<Permission>();
  on.answers.permission = () => late.promise;
  on.comeBack();
  on.answers.permission = async () => 'granted';
  await listening(on, field);
  late.resolve('granted');
  await settled();
  expect(on.session.row(field)).toEqual({ at: 'listening', heard: '' });
});

test.each([
  [{ model: 'missing' }, 'modelMissing'],
  [{ model: 'downloading' }, 'downloading'],
  [{ model: 'unsupported' }, 'notAvailable'],
  [{ model: 'error' }, 'failed'],
] as const)('with the German model %o a touch says why and starts nothing', async (state, at) => {
  const on = phone();
  const field = fieldOf();
  on.answers.state = async () => state;
  on.session.tap(field);
  await settled();
  expect(on.session.row(field)).toEqual({ at });
  expect(on.calls).toEqual(['state']);
  // Whatever kept it from working may have changed.
  on.answers.state = async () => ({ model: 'installed' });
  on.session.tap(field);
  await settled();
  expect(on.calls.at(-1)).toBe('start 1');
});

test('a phone that cannot dictate does not ask for the microphone', async () => {
  const on = phone();
  on.answers.permission = async () => 'askable';
  on.answers.state = async () => ({ model: 'unsupported' });
  on.session.tap(fieldOf());
  await settled();
  expect(on.calls).toEqual(['state']);
});

test('an unclear model is tried, and its error says what helps on this phone', async () => {
  for (const [reason, at] of [
    ['capabilityOnly', 'addKeyboard'],
    ['notAssignedToApp', 'modelMissing'],
  ] as const) {
    const on = phone();
    const field = fieldOf();
    on.answers.state = async () => ({ model: 'unclear', reason });
    await listening(on, field);
    on.say(1, { type: 'error', reason: 'modelMissing', code: '' });
    await settled();
    expect(on.session.row(field)).toEqual({ at });
    on.session.tap(field);
    await settled();
    // The answer it relied on was wrong, so it asks again.
    expect(on.calls.filter((call) => call === 'state')).toHaveLength(2);
  }
});

test('a download starts only on its own button and ends with what the phone then says', async () => {
  for (const [failed, state, at] of [
    [false, { model: 'installed' }, 'ready'],
    [false, { model: 'unclear', reason: 'notAssignedToApp' }, 'ready'],
    [true, { model: 'installed' }, 'ready'],
    [true, { model: 'unclear', reason: 'notAssignedToApp' }, 'downloadFailed'],
    [true, { model: 'missing' }, 'downloadFailed'],
    [false, { model: 'missing' }, 'modelMissing'],
    [false, { model: 'error' }, 'downloadFailed'],
    [false, { model: 'downloading' }, 'downloading'],
    [true, { model: 'unsupported' }, 'notAvailable'],
  ] as const) {
    const on = phone();
    const field = fieldOf();
    on.answers.state = async () => ({ model: 'missing' });
    on.session.tap(field);
    await settled();
    expect(on.calls).toEqual(['state']);
    on.answers.install = async () => ({ failed, state });
    on.session.download(field);
    expect(on.session.row(field)).toEqual({ at: 'downloading' });
    await settled();
    expect(on.session.row(field), `${failed} ${state.model}`).toEqual({ at });
    jest.advanceTimersByTime(3_600_000);
    expect(on.calls).toEqual(['state', 'install']);
  }
});

test('a touch during the download joins it, also in another field, and its end changes no newer attempt', async () => {
  const on = phone();
  const [first, second, third] = [fieldOf(), fieldOf(), fieldOf()];
  const end = Promise.withResolvers<{ failed: boolean; state: ModelState }>();
  on.answers.install = () => end.promise;
  on.session.download(first);
  on.answers.state = async () => ({ model: 'downloading' });
  for (const field of [first, second]) {
    on.session.tap(field);
    await settled();
    expect(on.session.row(field)).toEqual({ at: 'downloading' });
  }
  on.session.download(third);
  on.answers.state = async () => ({ model: 'installed' });
  await listening(on, third);
  end.resolve({ failed: false, state: { model: 'installed' } });
  await settled();
  expect([first, second].map(on.session.row)).toEqual([{ at: 'ready' }, { at: 'ready' }]);
  expect(on.session.row(third)).toEqual({ at: 'listening', heard: '' });
  expect(on.calls.filter((call) => call === 'install')).toHaveLength(1);
});

test.each(['dictationOff', 'notAvailable', 'nothingHeard', 'interrupted', 'failed'] as const)(
  'the phone’s error „%s“ stays in the row and inserts nothing',
  async (reason) => {
    const on = phone();
    const field = fieldOf();
    await listening(on, field);
    on.say(1, { type: 'interim', text: 'Zwei' });
    on.say(1, { type: 'error', reason, code: '' });
    await settled();
    expect(on.session.row(field)).toEqual({ at: reason });
    expect(on.calls.join()).not.toContain('insert');
  },
);

test('a permission taken away during the start is read again to say what helps', async () => {
  for (const [permission, at] of [
    ['blocked', 'blocked'],
    ['askable', 'refused'],
  ] as const) {
    const on = phone();
    const field = fieldOf();
    await listening(on, field);
    on.answers.permission = async () => permission;
    on.say(1, { type: 'error', reason: 'permission', code: '' });
    await settled();
    expect(on.session.row(field)).toEqual({ at });
  }
});

test('refused words stay in their field until they are inserted at the cursor of now or dropped', async () => {
  const on = phone();
  const [field, other] = [fieldOf(), fieldOf()];
  on.answers.insert = refusal('moved');
  await listening(on, field);
  on.say(1, { type: 'final', text: 'Ventil' });
  await settled();
  const kept = { at: 'words', words: 'Ventil', why: 'moved' } as const;
  expect(on.session.row(field)).toEqual(kept);

  // Neither its own microphone nor another field's touches them.
  on.session.tap(field);
  await listening(on, other, 2);
  on.session.cancel(other);
  on.session.cancel(field);
  expect(on.session.row(field)).toEqual(kept);
  expect(on.session.row(other)).toBeUndefined();

  on.answers.insert = refusal('full');
  on.answers.place = async () => ({ text: 'Alt', start: 3, end: 3 });
  on.session.insertWords(field);
  on.session.insertWords(field);
  await settled();
  expect(on.session.row(field)).toEqual({ ...kept, why: 'full' });
  expect(on.calls.filter((call) => call === 'insert " Ventil"')).toHaveLength(1);

  on.answers.insert = async () => ({ outcome: 'inserted' });
  on.session.insertWords(field);
  await settled();
  expect(on.session.row(field)).toBeUndefined();
});

test('words on their way into the field cannot be dropped, and those of a closed field never arrive', async () => {
  const on = phone();
  const field = fieldOf();
  on.answers.insert = refusal('changed');
  await listening(on, field);
  on.say(1, { type: 'final', text: 'Ventil' });
  await settled();
  const kept = { at: 'words', words: 'Ventil', why: 'changed' } as const;
  on.session.insertWords(field);
  on.session.dropWords(field);
  expect(on.session.row(field)).toEqual({ ...kept, busy: true });
  await settled();
  expect(on.session.row(field)).toEqual(kept);

  const place = Promise.withResolvers<Omit<Place, 'tag'>>();
  on.answers.place = () => place.promise;
  on.session.insertWords(field);
  on.session.leave(field);
  on.calls.length = 0;
  place.resolve({ text: '', start: 0, end: 0 });
  await settled();
  expect(on.calls).toEqual([]);
  expect(on.session.row(field)).toBeUndefined();
});

test('dropped words are gone', async () => {
  const on = phone();
  const field = fieldOf();
  on.answers.insert = refusal('changed');
  await listening(on, field);
  on.say(1, { type: 'final', text: 'Ventil' });
  await settled();
  on.session.dropWords(field);
  expect(on.session.row(field)).toBeUndefined();
});

test('words of a cancelled attempt never enter, also when the cursor is known only afterwards', async () => {
  const on = phone();
  const field = fieldOf();
  const place = Promise.withResolvers<Omit<Place, 'tag'>>();
  on.answers.place = () => place.promise;
  await listening(on, field);
  on.say(1, { type: 'final', text: 'Ventil' });
  on.session.cancel(field);
  await listening(on, field, 2);
  place.resolve({ text: '', start: 0, end: 0 });
  await settled();
  expect(on.calls.join()).not.toContain('insert');
  expect(on.session.row(field)).toEqual({ at: 'listening', heard: '' });
});

test('a field without a place keeps the words', async () => {
  const on = phone();
  const field = fieldOf();
  on.answers.place = () => Promise.reject(new Error('module gone'));
  await listening(on, field);
  on.say(1, { type: 'final', text: 'Ventil' });
  await settled();
  expect(on.session.row(field)).toEqual({ at: 'words', words: 'Ventil', why: 'gone' });
});

test('a phone that fails anywhere ends in a message, never in silence', async () => {
  const broken = () => Promise.reject(new Error('module gone'));
  for (const part of ['permission', 'ask'] as const) {
    const on = phone();
    const field = fieldOf();
    on.answers.permission = async () => 'askable';
    on.answers[part] = broken;
    on.session.tap(field);
    await settled();
    expect(on.session.row(field), part).toEqual({ at: 'failed' });
  }
  const on = phone();
  const field = fieldOf();
  on.answers.insert = broken;
  await listening(on, field);
  on.say(1, { type: 'final', text: 'Ventil' });
  await settled();
  expect(on.session.row(field)).toEqual({ at: 'failed' });
});

test('a tap on another field’s microphone cancels at once, and nothing late of the first reaches either', async () => {
  const on = phone();
  const [first, second] = [fieldOf(), fieldOf()];
  await listening(on, first);
  on.session.tap(second);
  expect(on.calls.at(-1)).toBe('cancel 1');
  expect(on.session.row(first)).toBeUndefined();
  on.say(1, { type: 'final', text: 'Ventil' });
  on.say(1, { type: 'error', reason: 'failed', code: '' });
  await settled();
  expect(on.session.row(first)).toBeUndefined();
  expect(on.session.row(second)).toEqual({ at: 'starting' });
  expect(on.calls.join()).not.toContain('insert');
});

test('a cancelled attempt never starts, whatever the phone still answers', async () => {
  const on = phone();
  const field = fieldOf();
  const state = Promise.withResolvers<ModelState>();
  on.answers.state = () => state.promise;
  on.session.tap(field);
  on.session.cancel(field);
  expect(on.session.row(field)).toBeUndefined();
  on.answers.state = () => new Promise(() => {});
  const next = fieldOf();
  on.session.press(next);
  state.resolve({ model: 'unsupported' });
  await settled();
  expect(on.session.row(field)).toBeUndefined();
  expect(on.session.row(next)).toEqual({ at: 'starting' });
  expect(on.calls.join()).not.toContain('start');
});

test('the reason of an error that comes too late leaves a newer attempt alone', async () => {
  const on = phone();
  const [field, next] = [fieldOf(), fieldOf()];
  await listening(on, field);
  const late = Promise.withResolvers<Permission>();
  on.answers.permission = () => late.promise;
  on.say(1, { type: 'error', reason: 'permission', code: '' });
  on.answers.permission = async () => 'granted';
  await listening(on, next, 2);
  late.resolve('blocked');
  await settled();
  expect(on.session.row(next)).toEqual({ at: 'listening', heard: '' });
  on.session.tap(next);
  expect(on.calls.at(-1)).toBe('finish 2');
});

test('words on their way into the field cannot be cancelled, and a refusal still keeps them', async () => {
  const on = phone();
  const [field, other] = [fieldOf(), fieldOf()];
  const late = Promise.withResolvers<Insertion>();
  on.answers.insert = () => late.promise;
  await listening(on, field);
  on.say(1, { type: 'interim', text: 'Ventil' });
  on.say(1, { type: 'final', text: 'Ventil' });
  await settled();
  const arriving = { at: 'finishing', heard: 'Ventil', busy: true } as const;
  on.session.cancel(field);
  on.session.tap(field);
  expect(on.session.row(field)).toEqual(arriving);
  // Another field may start meanwhile.
  await listening(on, other, 2);
  expect(on.session.row(field)).toEqual(arriving);
  late.resolve({ outcome: 'refused', reason: 'moved', words: 'Ventil' });
  await settled();
  expect(on.session.row(field)).toEqual({ at: 'words', words: 'Ventil', why: 'moved' });
  expect(on.session.row(other)).toEqual({ at: 'listening', heard: '' });
  expect(on.calls).not.toContain('cancel 1');
});

test('a field that its form hides keeps only words that found no way in', async () => {
  const on = phone();
  const field = fieldOf();
  await listening(on, field);
  on.session.hide(field);
  expect(on.calls.at(-1)).toBe('cancel 1');
  expect(on.session.row(field)).toBeUndefined();
  await listening(on, field, 2);
  on.say(2, { type: 'error', reason: 'nothingHeard', code: '' });
  await settled();
  on.session.hide(field);
  expect(on.session.row(field)).toBeUndefined();

  const late = Promise.withResolvers<Insertion>();
  on.answers.insert = () => late.promise;
  await listening(on, field, 3);
  on.say(3, { type: 'final', text: 'Ventil' });
  await settled();
  on.session.hide(field);
  late.resolve({ outcome: 'refused', reason: 'gone', words: 'Ventil' });
  await settled();
  const kept = { at: 'words', words: 'Ventil', why: 'gone' } as const;
  expect(on.session.row(field)).toEqual(kept);
  on.session.hide(field);
  expect(on.session.row(field)).toEqual(kept);
  on.session.leave(field);
  expect(on.session.row(field)).toBeUndefined();
});

test('a field that leaves takes its attempt and its words along', async () => {
  const on = phone();
  const [field, other] = [fieldOf(), fieldOf()];
  on.answers.insert = refusal('moved');
  await listening(on, other);
  on.say(1, { type: 'final', text: 'Ventil' });
  await settled();
  await listening(on, field, 2);
  on.session.leave(field);
  on.session.leave(other);
  expect(on.calls.at(-1)).toBe('cancel 2');
  expect([field, other].map(on.session.row)).toEqual([undefined, undefined]);
});

test('an ended attempt keeps no timer', async () => {
  const on = phone();
  const field = fieldOf();
  for (const end of [
    () => on.session.cancel(field),
    () => on.session.release(field, 10),
    () => on.session.taken(field, 10),
  ]) {
    on.session.press(field);
    await settled();
    end();
    expect(jest.getTimerCount()).toBe(0);
    on.session.cancel(field);
  }
});

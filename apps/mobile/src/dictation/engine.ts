import { z } from '@werkflow/contracts/zod';

const modelState = z.discriminatedUnion('model', [
  z.object({ model: z.enum(['installed', 'missing', 'downloading', 'unsupported', 'error']) }),
  z.object({
    model: z.literal('unclear'),
    reason: z.enum([
      // iPhone before iOS 26: the phone can do it, but does not say whether German is there.
      'capabilityOnly',
      // iOS 26: German is on the phone, but iOS has not assigned it to this app yet.
      'notAssignedToApp',
      // iOS 26: the status and the list of installed languages contradict each other.
      'statusDisagrees',
      // iOS 26: a status this version of the app does not know.
      'unknownStatus',
      // Android: the speech service refuses the question.
      'checkRefused',
      // Android: the speech service knows German but does not offer it now.
      'languageUnavailable',
    ]),
  }),
]);

/** Whether this phone turns German speech into text without a network. `error` means: ask again. */
export type ModelState = z.infer<typeof modelState>;

/** `askable`: the phone still shows its own question. `blocked`: only its settings help. */
export type Permission = 'granted' | 'askable' | 'blocked';

export type DictationError =
  | 'permission'
  | 'modelMissing'
  | 'notAvailable'
  /** iPhone before iOS 26: Siri and dictation are off in the settings. */
  | 'dictationOff'
  | 'nothingHeard'
  /** Another app, a call, the background or the next dictation took over. */
  | 'interrupted'
  | 'failed';

/** An attempt ends with exactly one `final` or `error`, or silently when it is cancelled. */
export type DictationEvent = { attempt: number } & (
  | { type: 'listening' }
  /** All words so far. The next event replaces them. */
  | { type: 'interim'; text: string }
  /** The microphone is off; the final words follow. */
  | { type: 'processing' }
  | { type: 'final'; text: string }
  /** `code` is the phone's own error for a test build. It never holds words. */
  | { type: 'error'; reason: DictationError; code: string }
);

type PermissionAnswer = { granted: boolean; canAskAgain: boolean };

/** The module in `modules/dictation`. It attaches the attempt's number where the phone reports an event. */
export type NativeDictation = {
  addListener: (name: 'onDictation', listener: (event: DictationEvent) => void) => unknown;
  state: () => Promise<unknown>;
  install: () => Promise<void>;
  permission: () => Promise<PermissionAnswer>;
  askPermission: () => Promise<PermissionAnswer>;
  start: (attempt: number) => Promise<void>;
  finish: (attempt: number) => Promise<void>;
  cancel: (attempt: number) => Promise<void>;
};

export type Attempt = {
  /** Turns the microphone off and waits for the final words. */
  finish: () => void;
  /** Drops the attempt at once. Nothing of it arrives any more. */
  cancel: () => void;
};

export type DictationEngine = {
  state: () => Promise<ModelState>;
  /** May take minutes. `state()` says `downloading` meanwhile. */
  install: () => Promise<{ failed: boolean; state: ModelState }>;
  permission: () => Promise<Permission>;
  askPermission: () => Promise<Permission>;
  start: (receive: (event: DictationEvent) => void) => Attempt;
};

const STATE_LIMIT_MS = 5_000;
/** How long the phone may stay silent before it listens and, from each event on, once the microphone is off. */
const SILENCE_LIMIT_MS = 10_000;

type Running = {
  attempt: number;
  receive: (event: DictationEvent) => void;
  finishing?: boolean;
  silence?: ReturnType<typeof setTimeout>;
};

/** An unclear model may be tried: the attempt stays offline and reports a missing model itself. */
export function canDictate({ model }: ModelState): boolean {
  return model === 'installed' || model === 'unclear';
}

/** Before iOS 26 only the person can load the language, in the iPhone's settings. */
export function canInstall(state: ModelState): boolean {
  return state.model === 'missing' || (state.model === 'unclear' && state.reason !== 'capabilityOnly');
}

const permissionOf = ({ granted, canAskAgain }: PermissionAnswer): Permission =>
  granted ? 'granted' : canAskAgain ? 'askable' : 'blocked';

export function dictationEngine(native: NativeDictation): DictationEngine {
  let lastAttempt = 0;
  let current: Running | undefined;

  function pass(event: DictationEvent): void {
    // An event can already be on its way when its attempt is cancelled.
    if (event.attempt !== current?.attempt) return;
    const { receive } = current;
    clearTimeout(current.silence);
    if (event.type === 'final' || event.type === 'error') current = undefined;
    else if (event.type === 'processing' || current.finishing) awaitWords(current);
    receive(event);
  }
  native.addListener('onDictation', pass);

  function awaitWords(running: Running): void {
    running.finishing = true;
    awaitPhone(running);
  }

  function awaitPhone(running: Running): void {
    clearTimeout(running.silence);
    running.silence = setTimeout(() => fail(running.attempt, 'silent'), SILENCE_LIMIT_MS);
  }

  /** Ends an attempt that the phone does not end itself. Its microphone may still be on. */
  function fail(attempt: number, code: string): void {
    if (current?.attempt !== attempt) return;
    ask(attempt, 'cancel');
    pass({ type: 'error', attempt, reason: 'failed', code });
  }

  /** The phone answers for the attempt itself; a call that fails must still end it. */
  function ask(attempt: number, call: 'start' | 'finish' | 'cancel'): void {
    native[call](attempt).catch(() => fail(attempt, call));
  }

  async function state(): Promise<ModelState> {
    const limit = Promise.withResolvers<ModelState>();
    const timer = setTimeout(() => limit.resolve({ model: 'error' }), STATE_LIMIT_MS);
    try {
      return modelState.parse(await Promise.race([native.state(), limit.promise]));
    } catch {
      return { model: 'error' };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    state,
    async install() {
      const failed = await native.install().then(
        () => false,
        () => true,
      );
      // "Started" and "finished" prove nothing. Only a fresh look does.
      return { failed, state: await state() };
    },
    permission: async () => permissionOf(await native.permission()),
    askPermission: async () => permissionOf(await native.askPermission()),
    start(receive) {
      const replaced = current;
      if (replaced) {
        clearTimeout(replaced.silence);
        ask(replaced.attempt, 'cancel');
      }
      const attempt = ++lastAttempt;
      current = { attempt, receive };
      // Android can fail to reach its recognizer without a word.
      awaitPhone(current);
      ask(attempt, 'start');
      // Last, because its receiver may start an attempt of its own, which then replaces this one.
      replaced?.receive({
        type: 'error',
        attempt: replaced.attempt,
        reason: 'interrupted',
        code: 'replaced',
      });
      return {
        finish: () => {
          if (current?.attempt !== attempt) return;
          awaitWords(current);
          ask(attempt, 'finish');
        },
        cancel: () => {
          if (current?.attempt !== attempt) return;
          clearTimeout(current.silence);
          current = undefined;
          ask(attempt, 'cancel');
        },
      };
    },
  };
}

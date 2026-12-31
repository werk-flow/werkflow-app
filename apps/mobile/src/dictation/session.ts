import type { AppStateStatus } from 'react-native';
import type { insertWords, notePlace, Place, Refusal } from '@/text-insertion';
import {
  canDictate,
  canInstall,
  type Attempt,
  type DictationEngine,
  type DictationError,
  type DictationEvent,
  type ModelState,
} from './engine';

/** A touch let go sooner is a tap, and the dictation goes on. A longer one was held to speak. */
const HOLD_MS = 300;
/** A busy app hears late that a scroll took the touch. So a finger that stays is a hold only after this wait. */
const LATE_MS = 100;

/**
 * A multi-line field, as a reference to its input on the screen: null while its form hides it. Its identity
 * keeps what one field shows apart from every other.
 */
export type DictationField = {
  current: {
    input: { current: Parameters<typeof notePlace>[0] };
    /** The field's `maxLength` of now. */
    limit: number | undefined;
  } | null;
};

/** What a field says once no attempt runs in it. */
type DictationNotice =
  | Exclude<DictationError, 'permission'>
  | 'refused'
  | 'blocked'
  | 'addKeyboard'
  | 'downloading'
  | 'downloadFailed'
  | 'ready';

/** What stands under the text of a field. Without a row its microphone rests. */
export type DictationRow =
  | { at: 'starting' | 'asking' | DictationNotice }
  /** `heard` is the preview. It never enters the field. */
  | { at: 'listening' | 'finishing'; heard: string; busy?: true }
  /** Words the field refused. They live only here, until the person inserts or drops them. */
  | { at: 'words'; words: string; why: Refusal; busy?: true };
/** The words are on their way into the field. Nothing can call them back, so no step is offered. */
export const isBusy = (row: DictationRow | undefined): boolean =>
  row !== undefined && 'busy' in row && row.busy === true;

type Run = {
  field: DictationField;
  /** What the field said before the touch, and the download it may have spoken of. A scroll brings it back. */
  before: DictationRow | undefined;
  loading: ReturnType<DictationEngine['install']> | undefined;
  /** The finger that started the attempt is still down. */
  down: boolean;
  /** The finger is down again on a running attempt. */
  again: boolean;
  /** Settles once the touch is a tap or a hold, and no longer the start of a scroll. */
  meant: PromiseWithResolvers<void>;
  hold: ReturnType<typeof setTimeout>;
  /** The person ended it. */
  over: boolean;
  heard: string;
  place?: Promise<Place | null>;
  attempt?: Attempt;
};

/** Why a phone that cannot dictate now cannot. */
function unusable(state: ModelState): DictationNotice {
  if (canInstall(state)) return 'modelMissing';
  if (state.model === 'downloading') return 'downloading';
  return state.model === 'error' ? 'failed' : 'notAvailable';
}

function afterDownload({ failed, state }: Awaited<ReturnType<DictationEngine['install']>>): DictationNotice {
  if (state.model === 'installed' || (!failed && canDictate(state))) return 'ready';
  if (state.model === 'error' || (failed && canInstall(state))) return 'downloadFailed';
  return unusable(state);
}

/** One space where the words would touch what stands around them. The words stay as the phone gave them. */
function spaced({ text, start, end }: Place, words: string): string {
  const before = /\S$/.test(text.slice(0, start)) && /^\S/.test(words) ? ' ' : '';
  const behind = /^[\p{L}\p{N}]/u.test(text.slice(end)) && /\S$/.test(words) ? ' ' : '';
  return before + words + behind;
}

/**
 * The course of every dictation in the app, from the touch to the words in the field. One attempt runs at a
 * time. An answer counts only for the attempt or the row that asked: what comes later changes nothing.
 */
export function dictationSession(parts: {
  engine: DictationEngine;
  notePlace: typeof notePlace;
  insertWords: typeof insertWords;
  app: { isActive: () => boolean; onChange: (listener: (state: AppStateStatus) => void) => void };
}) {
  const { engine, app } = parts;
  const rows = new Map<DictationField, DictationRow>();
  const listeners = new Set<() => void>();
  let run: Run | undefined;
  /** A touch on another field while `run` goes on. It takes over once it is a tap or a hold, and no scroll. */
  let next: Run | undefined;
  /** What the phone last said about its model, as long as a dictation can rely on it. */
  let usable: ModelState | undefined;
  let running: ReturnType<DictationEngine['install']> | undefined;
  let wakes: (() => void)[] = [];

  function show(field: DictationField, row?: DictationRow): void {
    if (row) rows.set(field, row);
    else rows.delete(field);
    for (const listener of listeners) listener();
  }
  function end(mine: Run, row?: DictationRow): void {
    clearTimeout(mine.hold);
    run = undefined;
    show(mine.field, row);
  }
  function cancel(field: DictationField): void {
    if (next?.field === field) {
      clearTimeout(next.hold);
      next = undefined;
      show(field);
    }
    if (run?.field !== field) return;
    run.attempt?.cancel();
    end(run);
  }

  function scrolled(mine: Run): void {
    cancel(mine.field);
    if (mine.before?.at === 'downloading' && mine.loading) follow(mine.field, mine.loading);
    else show(mine.field, mine.before);
  }

  app.onChange((state) => {
    if (state === 'background') return interrupt();
    if (state !== 'active') return;
    for (const wake of wakes) wake();
    wakes = [];
    for (const [field, row] of rows) if (row.at === 'blocked') void readAgain(field, row);
  });
  /**
   * The engine ends an attempt itself. One that has not reached it yet must not listen after the return. Only the
   * phone's own question may go on: on Android it puts the app into the background, too.
   */
  function interrupt(): void {
    if (next) cancel(next.field);
    if (run && !run.attempt && rows.get(run.field)?.at !== 'asking') end(run, { at: 'interrupted' });
  }
  /** The person may come back from the phone's settings. */
  async function readAgain(field: DictationField, row: DictationRow): Promise<void> {
    const permission = await engine.permission().catch(() => 'blocked');
    if (permission !== 'blocked' && rows.get(field) === row) show(field);
  }

  async function ask(mine: Run): Promise<void> {
    // The phone's question takes the touch away. After a yes it is as if the person had tapped.
    mine.down = false;
    show(mine.field, { at: 'asking' });
    const answer = await engine.askPermission();
    if (mine !== run) return;
    if (answer !== 'granted') return end(mine, { at: answer === 'blocked' ? 'blocked' : 'refused' });
    mine.over = false;
    show(mine.field, { at: 'starting' });
    if (!app.isActive()) await new Promise<void>((wake) => wakes.push(wake));
  }

  async function start(mine: Run): Promise<void> {
    const [permission, state] = await Promise.all([engine.permission(), usable ?? engine.state()]);
    // A question or a message comes only for a touch that is no scroll.
    if (permission !== 'granted' || !canDictate(state)) await mine.meant.promise;
    if (mine !== run) return;
    if (state.model === 'unsupported' || state.model === 'error') return end(mine, { at: unusable(state) });
    if (permission === 'blocked') return end(mine, { at: 'blocked' });
    if (permission === 'askable') await ask(mine);
    if (mine !== run) return;
    if (!canDictate(state)) {
      end(mine, { at: unusable(state) });
      if (state.model === 'downloading' && running) download(mine.field);
      return;
    }
    usable = state;
    // Android can load German after it said that it only begins.
    if (state.model === 'installed' && !running)
      for (const [field, row] of rows) if (row.at === 'downloading') show(field);
    if (mine.over) return end(mine, { at: 'nothingHeard' });
    // Without a place the words stay in the row.
    mine.place = parts.notePlace(mine.field.current?.input.current ?? null).catch(() => null);
    mine.attempt = engine.start((event) => {
      if (mine === run) void receive(mine, event).catch(() => fail(mine));
    });
  }
  async function fail(mine: Run): Promise<void> {
    await mine.meant.promise;
    if (mine === run) end(mine, { at: 'failed' });
  }

  async function receive(mine: Run, event: DictationEvent): Promise<void> {
    if (event.type === 'error') {
      const at = await reasonOf(event.reason);
      await mine.meant.promise;
      if (mine === run) end(mine, { at });
      return;
    }
    if (event.type === 'final') {
      // A scroll can still take the touch, and with it the words.
      await mine.meant.promise;
      return write(mine, event.text);
    }
    if (event.type === 'interim') mine.heard = event.text;
    if (event.type === 'processing') mine.over = true;
    show(mine.field, { at: mine.over ? 'finishing' : 'listening', heard: mine.heard });
  }

  async function reasonOf(error: DictationError): Promise<DictationNotice> {
    if (error === 'permission') return (await engine.permission()) === 'blocked' ? 'blocked' : 'refused';
    if (error !== 'modelMissing') return error;
    const relied = usable;
    usable = undefined;
    // Only an iPhone before iOS 26 is unclear about a model the app cannot load.
    return relied?.model === 'unclear' && !canInstall(relied) ? 'addKeyboard' : error;
  }

  async function write(mine: Run, words: string): Promise<void> {
    const place = (await mine.place) ?? null;
    if (mine !== run) return;
    if (!words.trim()) return end(mine, { at: 'nothingHeard' });
    const row: DictationRow = { at: 'finishing', heard: mine.heard, busy: true };
    end(mine, row);
    const next = await insert(mine.field, place, words).catch((): DictationRow => ({ at: 'failed' }));
    if (rows.get(mine.field) === row) show(mine.field, next);
  }
  /** Returns the row that keeps refused words. */
  async function insert(
    field: DictationField,
    place: Place | null,
    words: string,
  ): Promise<DictationRow | undefined> {
    if (!place) return { at: 'words', words, why: 'gone' };
    const answer = await parts.insertWords(place, spaced(place, words), field.current?.limit);
    return answer.outcome === 'refused' ? { at: 'words', words, why: answer.reason } : undefined;
  }

  function finish(mine: Run): void {
    if (mine.over) return;
    mine.over = true;
    if (!mine.attempt) return;
    show(mine.field, { at: 'finishing', heard: mine.heard });
    mine.attempt.finish();
  }

  function press(field: DictationField): void {
    if (run?.field === field) {
      run.again = true;
      return;
    }
    // A new attempt would cost the words that wait in the row.
    const row = rows.get(field);
    if (row?.at === 'words' || isBusy(row)) return;
    if (next) cancel(next.field);
    const meant = Promise.withResolvers<void>();
    const stays = () => {
      if (mine === next) begin(mine);
      meant.resolve();
    };
    const mine: Run = {
      field,
      before: row,
      loading: running,
      down: true,
      again: false,
      meant,
      hold: setTimeout(() => (mine.hold = setTimeout(stays, LATE_MS)), HOLD_MS),
      over: false,
      heard: '',
    };
    show(field, { at: 'starting' });
    if (run) next = mine;
    else begin(mine);
  }
  function begin(mine: Run): void {
    next = undefined;
    if (run) cancel(run.field);
    run = mine;
    start(mine).catch(() => fail(mine));
  }
  /** The finger is off the button of `field` after `ms`, let go or `taken` by a scroll. */
  function lift(field: DictationField, ms: number, taken: boolean): void {
    if (next?.field === field) {
      if (taken && ms < HOLD_MS) return scrolled(next);
      begin(next);
    }
    if (run?.field !== field) return;
    const { again, down } = run;
    run.again = run.down = false;
    clearTimeout(run.hold);
    if (again) {
      if (taken && ms < HOLD_MS) return;
      // Ended before the phone could listen: it must not even ask for the microphone any more.
      if (run.attempt) finish(run);
      else end(run, { at: 'nothingHeard' });
    } else if (down) {
      if (ms >= HOLD_MS) finish(run);
      else if (taken) return scrolled(run);
      run.meant.resolve();
    }
  }
  const release = (field: DictationField, ms: number): void => lift(field, ms, false);

  /** Loads German. A second field that asks meanwhile waits for the same download. */
  function download(field: DictationField): void {
    running ??= engine.install().finally(() => {
      running = undefined;
    });
    follow(field, running);
  }
  function follow(field: DictationField, loading: ReturnType<DictationEngine['install']>): void {
    const row: DictationRow = { at: 'downloading' };
    show(field, row);
    void loading.then((result) => {
      const at = afterDownload(result);
      if (at !== 'downloading' && rows.get(field) === row) show(field, { at });
    });
  }

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    row: (field: DictationField) => rows.get(field),
    press,
    release,
    taken: (field: DictationField, ms: number): void => lift(field, ms, true),
    /** A screen reader's activation, a key or „Erneut versuchen“. */
    tap(field: DictationField): void {
      press(field);
      release(field, 0);
    },
    download,
    cancel,
    /** Puts refused words at the cursor of now. */
    insertWords(field: DictationField): void {
      const kept = rows.get(field);
      if (kept?.at !== 'words' || kept.busy) return;
      const row: DictationRow = { ...kept, busy: true };
      show(field, row);
      void parts
        .notePlace(field.current?.input.current ?? null)
        .then((place) => (rows.get(field) === row ? insert(field, place, kept.words) : undefined))
        .catch(() => kept)
        .then((next) => {
          if (rows.get(field) === row) show(field, next);
        });
    },
    /** Not while they are on their way into the field: they would still arrive. */
    dropWords(field: DictationField): void {
      const row = rows.get(field);
      if (row?.at === 'words' && !row.busy) show(field);
    },
    /** The form hides the field. Only words that found no way in wait until it shows the field again. */
    hide(field: DictationField): void {
      cancel(field);
      const row = rows.get(field);
      if (row && row.at !== 'words' && !isBusy(row)) show(field);
    },
    /** The field and its form are closed. */
    leave(field: DictationField): void {
      cancel(field);
      show(field);
    },
  };
}

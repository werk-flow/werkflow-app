import { afterAll, expect, mock, setSystemTime, test } from 'bun:test';
import {
  correctionScope,
  deletionScope,
  type ClockDeviceView,
  type HeadAnswer,
} from '@werkflow/domain/time-outbox';
import {
  CLOCKED_OUT,
  SESSION_ID,
  WORKER,
  capture,
  command,
  installTabLocks,
  installTimeOutboxStorage,
  resetDevice,
  storage,
} from '@/lib/testing/fixtures/time-outbox';
import { preserveTestProperties } from '@/lib/testing/test-properties';
import { z } from '@/lib/zod';

// Every way a chain can meet an unreadable record, a hidden tap and the person's step, before and after
// it became notes (decision record 0010, "a time event of a device whose clock is wrong is not
// recorded"). The tests replace the Supabase client module, so the file runs them in a `bun test`
// process of its own.

const ISOLATED_FLAG = 'CLOCK_NOTES_ISOLATED_RUN';

if (process.env[ISOLATED_FLAG] === '1') await isolatedTests();
else
  test('no note is sent, nothing leaves the phone unshown, and every state ends', async () => {
    const child = Bun.spawn([process.execPath, 'test', import.meta.path], {
      cwd: `${import.meta.dir}/../../..`,
      env: { ...process.env, [ISOLATED_FLAG]: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(code, `${stdout}\n${stderr}`).toBe(0);
  });

async function isolatedTests(): Promise<void> {
  afterAll(() => setSystemTime());
  installTimeOutboxStorage();
  installTabLocks();
  afterAll(preserveTestProperties(globalThis, 'window', 'fetch'));
  /** What the server recorded: its clock check passes, because the phone's clock is right by now. */
  const sent: string[] = [];
  Object.assign(globalThis, {
    window: { addEventListener: () => undefined, removeEventListener: () => undefined },
    fetch: async (_url: string, init: RequestInit) => {
      const { operations } = z
        .object({ operations: z.array(z.object({ operationId: z.string() })) })
        .parse(JSON.parse(String(init.body)));
      const operationId = operations[0]?.operationId ?? '';
      sent.push(operationId);
      const state = { sessionId: SESSION_ID, segmentId: null, version: 1 };
      return Response.json({ results: [{ operationId, outcome: 'accepted', code: 'accepted', state }] });
    },
  });
  void mock.module('@/lib/supabase/client', () => ({
    createSupabaseBrowserClient: () => ({
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: WORKER.userId }, access_token: 'token-of-the-worker' } },
          error: null,
        }),
      },
    }),
  }));
  const {
    holdClock,
    outboxChanged,
    removeShownTimeEvents,
    sendOwnTimeEvents,
    setAsideShownStop,
    timeUnsentSource,
  } = await import('./clock-device');
  const { settleFirstTimeEvent } = await import('./time-outbox');
  const { readTimeOutbox } = await import('./time-outbox-store');

  const NOW = new Date('2026-11-11T12:00:00.000Z');
  /** Older than 7 days, so the chain offers its steps before any answer. The clock was set back before the end. */
  const TAPS = [
    ['start', '2026-11-01T06:00:00.000Z'],
    ['switch', '2026-11-01T09:00:00.000Z'],
    ['end', '2026-11-01T07:00:00.000Z'],
    ['start', '2026-11-01T10:00:00.000Z'],
  ] as const;
  const STOPS = { none: null, before: '05:00', between: '08:00', after: '11:00' };
  const KEPT = 'werkflow:unsent:clock:';

  function keep(capturedAt: string, id: string, value: Record<string, unknown>): string {
    const key = `${KEPT}${String(Date.parse(capturedAt)).padStart(15, '0')}:1:${id}`;
    storage.set(key, JSON.stringify({ ...WORKER, ...value }));
    return key;
  }
  /** A readable tap outside the outbox: behind a stop, or kept by a page while a question was open. */
  function keepTap(inFlight: boolean): string {
    const { operationId, selection } = command('end');
    keep(NOW.toISOString(), operationId, {
      version: 1,
      operationId,
      action: 'end',
      selection,
      expectedSessionId: null,
      expectedVersion: null,
      capturedAt: NOW.toISOString(),
      triedOnline: inFlight,
      inFlight,
      wipeGeneration: '',
      base: null,
      readAt: null,
    });
    return operationId;
  }
  /** Every id the phone still holds: the outbox, the kept taps and records, and the set-aside ones. */
  async function held(): Promise<string> {
    const { events } = await readTimeOutbox(WORKER);
    return JSON.stringify([events.map(({ operationId }) => operationId), [...storage.keys()]]);
  }

  for (const chain of ['ordinary', 'notes, asked before', 'notes, asked after'] as const)
    for (const stop of ['none', 'before', 'between', 'after'] as const)
      for (const hidden of ['no tap', 'tap', 'open call', 'taken in'] as const)
        for (const step of ['filed', 'deleted', 'discarded', 'set aside', 'late answer'] as const) {
          if (step === 'set aside' && stop === 'none') continue;
          // Behind a stop no tap is taken in.
          if (hidden === 'taken in' && stop !== 'none') continue;
          test(`${chain}; record: ${stop}; hidden: ${hidden}; ${step}`, async () => {
            setSystemTime(NOW);
            await resetDevice();
            sent.length = 0;
            let view: ClockDeviceView | null = null;
            const seen = (): ClockDeviceView | null => view;
            const release = await holdClock(WORKER, (next) => void (view = next), '');
            const ids: string[] = [];
            for (const [action, at] of TAPS) {
              const tap = command(action);
              ids.push(tap.operationId);
              await capture(WORKER, tap, { at });
            }
            const stopAt = STOPS[stop];
            const record =
              stopAt && keep(`2026-11-01T${stopAt}:00.000Z`, 'from-a-newer-version', { kind: 'new' });
            const settle = async (answer: HeadAnswer) => {
              await settleFirstTimeEvent(WORKER, ids[0] ?? '', answer, NOW);
              await outboxChanged();
            };
            const stopped = (code: string) =>
              settle({ kind: 'stopped', verdict: { outcome: 'conflict', code } });

            await outboxChanged();
            /** What the sign-out's question names, asked at the same moment. */
            const named = async () =>
              (await timeUnsentSource.summarize('session')).flatMap((item) => item.ids);
            let asked = seen();
            let askedToDiscard = await named();
            await stopped(chain === 'ordinary' ? 'correction_required' : 'device_clock_wrong');
            if (chain !== 'notes, asked before') {
              asked = seen();
              askedToDiscard = await named();
            }
            if (!asked) throw new Error('the chain is shown');
            if (hidden === 'taken in') {
              const tap = command('end');
              ids.push(tap.operationId);
              await capture(WORKER, tap, { at: NOW.toISOString() });
            } else if (hidden !== 'no tap') ids.push(keepTap(hidden === 'open call'));

            /** What the person confirmed, a filed request covered, or the server recorded. */
            const settled = new Set<string>();
            const remove = async (shown: ClockDeviceView['events'], reason: 'filed' | 'deleted') => {
              const named = shown.map(({ operationId }) => operationId);
              if (reason === 'deleted' || chain === 'ordinary') for (const id of named) settled.add(id);
              await removeShownTimeEvents(WORKER, named, CLOCKED_OUT, reason);
            };
            const nothingLost = async (): Promise<void> => {
              const phone = await held();
              const gone = [...ids, ...(record ? ['from-a-newer-version'] : [])].filter(
                (id) => !phone.includes(id),
              );
              const accounted = [...settled, ...sent].join(' ');
              expect(gone.filter((id) => !accounted.includes(id))).toEqual([]);
            };

            if (step === 'filed') {
              const covered = correctionScope(asked);
              expect(covered.filter(({ status }) => status === 'unreadable')).toEqual([]);
              await remove(covered, 'filed');
              // The storage keeps the record even from a request that names it.
              if (record) await removeShownTimeEvents(WORKER, [record], CLOCKED_OUT, 'filed');
            } else if (step === 'deleted') await remove(deletionScope(asked), 'deleted');
            else if (step === 'discarded') {
              for (const id of askedToDiscard) settled.add(id);
              await timeUnsentSource.discard('session', askedToDiscard);
            } else if (step === 'set aside') await setAsideShownStop(record ?? '');
            else {
              if (chain === 'ordinary') settled.add(ids[0] ?? '');
              await settle({
                kind: 'recorded',
                state: { sessionId: SESSION_ID, segmentId: null, version: 1 },
              });
            }
            await nothingLost();

            // The open call ends without an answer, the clock is right, and the person goes on as the panel offers.
            setSystemTime(new Date(NOW.getTime() + 3_600_000));
            let turns = 0;
            for (await sendOwnTimeEvents(); seen(); await sendOwnTimeEvents()) {
              const shown = seen();
              expect((turns += 1), JSON.stringify(shown?.events.map(({ status }) => status))).toBeLessThan(7);
              await nothingLost();
              if (shown?.status === 'set_aside')
                await remove(
                  shown.setAside.map(({ key, capturedAt }) => ({
                    operationId: key,
                    capturedAt,
                    action: 'switch',
                    selection: null,
                    expected: null,
                    status: 'unreadable',
                    code: null,
                  })),
                  'deleted',
                );
              else if (shown?.status === 'stopped') await remove(deletionScope(shown), 'deleted');
            }
            await nothingLost();
            if (chain !== 'ordinary') expect(sent).toEqual([]);
            expect((await readTimeOutbox(WORKER)).events).toEqual([]);
            expect([...storage.keys()].filter((key) => key.startsWith(KEPT))).toEqual([]);
            release();
          });
        }
}

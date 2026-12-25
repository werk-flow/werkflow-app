// Rule test: a run that gives up on its Boat machine first brings back the groups that finished there,
// and nothing of the others, so a partial result proves only what a complete run's would.
// check:changed scans scripts/boat/finished-groups.ts
import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { z } from '../../zod';
import { reusableGroupResult } from '../evidence/group-evidence';
import { readReportHistory } from '../evidence/report-history';
import { temporaryDirectory } from '../temporary-directory';
import { boatClient } from './boat-api';
import { runOrFetchFinished } from './finished-groups';
import { importResults, unavailable } from './verify-on-boat';

const digest = 'a'.repeat(64);
const REPORT = '.agent-logs/verification/new';
const RUNS = '.agent-logs/playwright-runs';

function write(root: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

const result = (groupId: string, status: string, runKey: string | null) => ({
  groupId,
  status,
  runKey,
  fingerprint: digest,
  startedAt: '2026-12-22T19:50:00.000Z',
  completedAt: '2026-12-22T19:51:00.000Z',
  durationMs: 60_000,
  buildId: null,
  logPath: `/checkout/${REPORT}/${groupId.replaceAll(':', '-')}.log`,
  reason: null,
});

/** A machine in the middle of a run: one unit, one passed and one failed browser group are finished, one runs. */
function busyMachine(
  results = [
    result('unit:all', 'passed', null),
    result('golden:passed', 'passed', 'ok'),
    result('golden:failed', 'failed', 'bad'),
  ],
) {
  const home = temporaryDirectory('boat-home-');
  const repository = join(home, "check'out");
  mkdirSync(join(home, '.bun/bin'), { recursive: true });
  symlinkSync(process.execPath, join(home, '.bun/bin/bun'));
  mkdirSync(repository);
  symlinkSync(resolve(import.meta.dir, '../../../scripts'), join(repository, 'scripts'));
  const run = (key: string, status: string) => ({
    [`${RUNS}/${key}/manifest.json`]: JSON.stringify({ status }),
    [`${RUNS}/${key}/playwright/results/trace.zip`]: 'trace',
  });
  write(repository, {
    '.agent-logs/verification/old/report.json': '{}',
    [`${REPORT}/report.json`]: JSON.stringify({
      id: 'new',
      startedAt: '2026-12-22T19:47:08.161Z',
      completedAt: null,
      mode: 'change',
      target: 'local',
      status: 'running',
      scope: 'all-required-groups',
      selected: ['unit:all', 'golden:passed', 'golden:failed', 'golden:running'],
      snapshot: { version: 1, files: {}, environment: digest },
      results,
    }),
    [`${REPORT}/planned-groups.json`]: JSON.stringify(
      ['unit:all', 'golden:passed', 'golden:failed', 'golden:running'].map((groupId) => ({
        groupId,
        fingerprint: digest,
        logPath: `/checkout/${REPORT}/${groupId.replaceAll(':', '-')}.log`,
      })),
    ),
    // Another group publishes the report at this moment; the file is gone before tar reads it.
    [`${REPORT}/report.json.7.a1b2c3.tmp`]: '{',
    [`${REPORT}/unit-all.log`]: 'log',
    [`${REPORT}/golden-failed.log`]: 'log',
    [`${REPORT}/golden-running.log`]: 'half a l',
    ...run('ok', 'passed'),
    ...run('bad', 'failed'),
    ...run('unfinished', 'running'),
  });
  write(home, { 'evidence-before.txt': '.agent-logs/verification/old\n' });
  return { home, repository };
}

afterEach(() => {
  setSystemTime();
});

/** Runs a command on `machine` whose status reads answer `failure`; every later command really runs there. */
async function giveUp(
  machine: ReturnType<typeof busyMachine>,
  failure: () => Response,
  interrupt = new AbortController(),
  packing: 'ends' | 'stays running' | 'is unreadable' = 'ends',
) {
  let clock = Date.parse('2026-12-22T19:47:08Z');
  setSystemTime(clock);
  const commands: { exitCode: number; stdout: string }[] = [];
  let packReads = 0;
  const client = boatClient(
    'boat_secret',
    () => ({ within: true, line: 'room left' }),
    async (url, init) => {
      if (url.endsWith('/commands')) {
        const { command } = z.object({ command: z.string() }).parse(JSON.parse(String(init?.body)));
        const ran = commands.length
          ? spawnSync('bash', ['-c', command], {
              env: { ...process.env, HOME: machine.home },
              encoding: 'utf8',
            })
          : { status: 0, stdout: '' };
        commands.push({ exitCode: ran.status ?? 1, stdout: ran.stdout });
        return Response.json({ processId: commands.length });
      }
      if (url.includes('/commands/1?')) {
        setSystemTime((clock += 60_000));
        return failure();
      }
      if (url.includes('/commands/2?')) {
        setSystemTime((clock += 60_000));
        packReads++;
        if (packing === 'is unreadable') return badGateway();
        if (packing === 'ends')
          return Response.json({ status: 'exited', running: false, stderr: '', ...commands[1] });
        const stdout = packReads === 1 ? commands[1]?.stdout : '';
        return Response.json({ status: 'running', running: true, exitCode: null, stderr: '', stdout });
      }
      if (url.endsWith('/files/download-url')) {
        expect(JSON.parse(String(init?.body))).toEqual({ path: '/home/user/finished.tgz' });
        return Response.json({ url: 'https://box.example/finished' });
      }
      return new Response(readFileSync(join(machine.home, 'finished.tgz')));
    },
  );
  const lines: string[] = [];
  let output = '';
  const checkout = temporaryDirectory('boat-checkout-');
  const boat = { id: 'bx_test', client, log: (line: string) => lines.push(line), pollMs: 1 };
  const context = { signal: interrupt.signal, log: boat.log };
  const error = await runOrFetchFinished(
    { ...boat, repository: machine.repository },
    'bash ~/remote-verify.sh',
    { stdout: (text) => (output += text), stderr: () => undefined },
    interrupt.signal,
    (packed) =>
      importResults(boat, { folder: temporaryDirectory('boat-run-'), repository: checkout }, context, packed),
  ).catch((failed: unknown) => failed);
  return { checkout, commands, error, lines, output, packReads };
}
const badGateway = () => new Response('', { status: 502 });
const lost = () => Response.json({ status: 'lost', running: false, exitCode: null, stdout: '', stderr: '' });

test.each([
  ['an outage that outlasts the wait', badGateway, 'Boat answered 502 unknown.'],
  ['a command Boat lost', lost, 'Boat lost the command on machine bx_test.'],
])(
  'after %s only the finished groups come back, and the run stays unavailable',
  async (_case, failure, reason) => {
    const { checkout, error, output } = await giveUp(busyMachine(), failure);
    expect(unavailable(error, new AbortController().signal)).toEqual({ unavailable: reason });

    const [report] = readReportHistory(
      join(checkout, '.agent-logs/verification'),
      join(checkout, '.agent-logs/history.json'),
    );
    expect(report?.status).toBe('failed');
    expect(report?.completedAt).toBeString();
    // The group the run still waited for is blocked, so a repair plan selects it again.
    expect(report?.results.map(({ groupId, status }) => `${groupId} ${status}`)).toEqual([
      'unit:all passed',
      'golden:passed passed',
      'golden:failed failed',
      'golden:running blocked',
    ]);
    const proof = (groupId: string) =>
      reusableGroupResult({ groupId, fingerprint: digest, results: report?.results ?? [] })?.status;
    expect(['unit:all', 'golden:passed', 'golden:failed', 'golden:running'].map(proof)).toEqual([
      'passed',
      'passed',
      undefined,
      undefined,
    ]);
    const came = (path: string) => existsSync(join(checkout, path));
    expect(came(`${RUNS}/ok/manifest.json`)).toBe(true);
    expect(came(`${RUNS}/bad/playwright/results/trace.zip`)).toBe(true);
    expect(came(`${RUNS}/unfinished`)).toBe(false);
    expect(came(`${REPORT}/unit-all.log`)).toBe(true);
    expect(came(`${REPORT}/golden-running.log`)).toBe(false);
    expect(came(`${REPORT}/report.json.7.a1b2c3.tmp`)).toBe(false);
    expect(output).toContain('Run bun run test:runs cleanup bad on the workstation.');
    expect(output).toContain('[boat] 3 finished groups come back.');
  },
);

test('a run without a finished group fetches nothing and keeps its own failure', async () => {
  const { checkout, error, lines } = await giveUp(busyMachine([]), lost);
  expect(String(error)).toContain('Boat lost the command');
  expect(lines.at(-1)).toBe('No finished group came back.');
  expect(existsSync(join(checkout, '.agent-logs'))).toBe(false);
});

test('packing waits out no second outage, and ends though Boat still reports it running', async () => {
  const unreadable = await giveUp(busyMachine(), lost, undefined, 'is unreadable');
  expect(unreadable.packReads).toBe(2);
  expect(existsSync(join(unreadable.checkout, '.agent-logs'))).toBe(false);

  const stale = await giveUp(busyMachine(), lost, undefined, 'stays running');
  expect(stale.packReads).toBeLessThan(40);
  expect(existsSync(join(stale.checkout, `${REPORT}/report.json`))).toBe(true);
});

test('packing that cannot run or fails ends too, though Boat still reports it running', async () => {
  const broken = busyMachine();
  write(broken.repository, { [`${REPORT}/report.json`]: '{' });
  // The run was lost before its checkout was complete, so the packing script is not there.
  const early = busyMachine();
  rmSync(join(early.repository, 'scripts'));
  for (const machine of [broken, early]) {
    const failed = await giveUp(machine, lost, undefined, 'stays running');
    expect(failed.packReads).toBeLessThan(40);
    expect(failed.lines.at(-1)).toBe('No finished group came back.');
    expect(existsSync(join(failed.checkout, '.agent-logs'))).toBe(false);
  }
});

test('a machine that is gone, a rejected key and Ctrl-C ask the machine for nothing more', async () => {
  const interrupt = new AbortController();
  const stop = () => {
    interrupt.abort(new Error('interrupted'));
    return badGateway();
  };
  for (const [failure, controller] of [
    [() => Response.json({ code: 'not_found' }, { status: 404 }), undefined],
    [() => Response.json({ code: 'api_key_expired' }, { status: 403 }), undefined],
    [stop, interrupt],
  ] as const)
    expect((await giveUp(busyMachine(), failure, controller)).commands).toHaveLength(1);
});

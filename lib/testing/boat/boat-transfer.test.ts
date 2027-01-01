// Rule test: only the files that differ from HEAD travel to a Boat machine, and a dropped or stalled
// transfer is retried on a fresh request before the run falls back, so a finished run's results are
// never thrown away for one reset.
import { afterEach, expect, jest, mock, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { boatClient } from './boat-api';
import { type BoatBudget } from './boat-budget';
import { gitEnvironment } from './git-environment';
import {
  changedSinceHead,
  importResults,
  rebuiltTreeProblem,
  tarPackArguments,
  treeFiles,
  uploadRun,
} from './verify-on-boat';
import { temporaryDirectory } from '../temporary-directory';

afterEach(() => {
  mock.restore();
});

/** A budget with room left: these tests start machines without asking werkflow-planning. */
const withinBudget: BoatBudget = () => ({ within: true, line: '$1.00 of the $20.00 Boat budget is spent.' });

/** A results archive as remote-verify.sh packs it: one report under .agent-logs/. */
function resultsArchive(): Uint8Array {
  const work = temporaryDirectory('boat-results-');
  mkdirSync(join(work, '.agent-logs', 'verification', 'r1'), { recursive: true });
  writeFileSync(join(work, '.agent-logs', 'verification', 'r1', 'report.json'), '{"ok":true}');
  execFileSync('tar', ['-czf', join(work, 'results.tgz'), '.agent-logs'], { cwd: work });
  return readFileSync(join(work, 'results.tgz'));
}

const reset = () =>
  Object.assign(new TypeError('ECONNRESET: The socket connection was closed unexpectedly.'), {
    code: 'ECONNRESET',
  });

/** A machine whose results download answers each signed-URL read with `answers`' next entry. */
function machineAnswering(answers: (() => Response)[]) {
  const signedUrls: string[] = [];
  const client = boatClient('boat_secret', withinBudget, async (url, init) => {
    if (url.endsWith('/files/download-url')) {
      signedUrls.push(`https://box.example/results/${signedUrls.length}`);
      return Response.json({ url: signedUrls.at(-1) });
    }
    expect(init?.signal).toBeDefined();
    const answer = answers.shift();
    if (!answer) throw new Error('no answer left');
    return answer();
  });
  return { machine: { id: 'bx_test', client, log: () => undefined }, signedUrls };
}

function checkout() {
  return {
    folder: temporaryDirectory('boat-run-'),
    repository: temporaryDirectory('boat-checkout-'),
  };
}

test("a connection reset while the results come back retries on a fresh request and imports the run's results", async () => {
  const archive = resultsArchive();
  const { machine, signedUrls } = machineAnswering([
    () => {
      throw reset();
    },
    () => new Response(archive.slice()),
  ]);
  const run = checkout();
  const waits: number[] = [];
  const lines: string[] = [];
  await importResults(machine, run, {
    signal: new AbortController().signal,
    log: (line) => lines.push(line),
    wait: async (milliseconds) => {
      waits.push(milliseconds);
    },
  });
  expect(readFileSync(join(run.repository, '.agent-logs', 'verification', 'r1', 'report.json'), 'utf8')).toBe(
    '{"ok":true}',
  );
  // Each attempt asks Boat for its own signed URL.
  expect(signedUrls).toHaveLength(2);
  expect(waits).toEqual([2_000]);
  expect(lines[0]).toBe('The results download failed (ECONNRESET); attempt 2 of 4 in 2 s.');
  // The download's size and time follow, as the upload's do.
  expect(lines[1]).toMatch(/^Downloaded the results \(0\.0 MB\) in \d+\.\d s\.$/);
  expect(lines).toHaveLength(2);
});

// werk-flow/werkflow-planning#1125: a 5 GB archive ended the download with "Out of memory".
test('the archive is written while it arrives, never held whole in memory', async () => {
  const chunk = new Uint8Array(1024 * 1024);
  const run = checkout();
  let sent = 0;
  let mostHeld = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const file = join(run.folder, 'results.tgz');
      mostHeld = Math.max(mostHeld, sent - (existsSync(file) ? statSync(file).size : 0));
      if (sent === 64 * chunk.byteLength) return controller.close();
      sent += chunk.byteLength;
      controller.enqueue(chunk);
    },
  });
  const { machine } = machineAnswering([() => new Response(body)]);
  // 64 MB of zeros are no archive, though macOS's tar reads them as an empty one: the import refuses
  // them once they are all on disk.
  await expect(
    importResults(machine, run, { signal: new AbortController().signal, log: () => undefined }),
  ).rejects.toThrow('The Boat results archive was refused: it is no gzip file.');
  expect(sent).toBe(64 * chunk.byteLength);
  expect(mostHeld).toBeLessThan(16 * chunk.byteLength);
});

test('an archive without evidence is refused, so a run that passed there does not pass here', async () => {
  const work = temporaryDirectory('boat-empty-');
  mkdirSync(join(work, '.agent-logs/verification'), { recursive: true });
  for (const [content, reason] of [
    [['-T', '/dev/null'], 'it holds no evidence.'],
    [['.agent-logs'], 'it holds only empty folders.'],
  ] as const) {
    execFileSync('tar', ['-czf', 'results.tgz', ...content], { cwd: work });
    const { machine } = machineAnswering([() => new Response(readFileSync(join(work, 'results.tgz')))]);
    await expect(
      importResults(machine, checkout(), { signal: new AbortController().signal, log: () => undefined }),
    ).rejects.toThrow(`The Boat results archive was refused: ${reason}`);
  }
});

test('a download that brings no byte for a minute is repeated whole', async () => {
  const archive = resultsArchive();
  let pulls = 0;
  const stalling = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulls++ === 0) return controller.enqueue(archive.slice(0, 20));
      jest.advanceTimersByTime(60_000);
      // Never answers, as a stalled connection.
      return new Promise<void>(() => undefined);
    },
  });
  const { machine, signedUrls } = machineAnswering([
    () => new Response(stalling),
    () => new Response(archive.slice()),
  ]);
  const run = checkout();
  const lines: string[] = [];
  jest.useFakeTimers();
  try {
    await importResults(machine, run, {
      signal: new AbortController().signal,
      log: (line) => lines.push(line),
      wait: async () => undefined,
    });
  } finally {
    jest.useRealTimers();
  }
  expect(signedUrls).toHaveLength(2);
  expect(lines[0]).toContain('no data for 60 s');
  expect(existsSync(join(run.repository, '.agent-logs', 'verification', 'r1', 'report.json'))).toBe(true);
});

test('a download that keeps arriving may last longer than a minute', async () => {
  const archive = resultsArchive();
  const parts = [archive.slice(0, 20), archive.slice(20, 40), archive.slice(40)];
  const slow = new ReadableStream<Uint8Array>({
    pull(controller) {
      const part = parts.shift();
      if (!part) return controller.close();
      if (parts.length < 2) jest.advanceTimersByTime(35_000);
      controller.enqueue(part);
    },
  });
  const { machine, signedUrls } = machineAnswering([() => new Response(slow)]);
  const run = checkout();
  jest.useFakeTimers();
  try {
    await importResults(machine, run, {
      signal: new AbortController().signal,
      log: () => undefined,
      wait: async () => undefined,
    });
  } finally {
    jest.useRealTimers();
  }
  expect(signedUrls).toHaveLength(1);
  expect(existsSync(join(run.repository, '.agent-logs', 'verification', 'r1', 'report.json'))).toBe(true);
});

test('a stalled upload gives way to one fresh request at its deadline, and a second stall fails the upload', async () => {
  const deadlines = new Map<number, AbortController>();
  spyOn(AbortSignal, 'timeout').mockImplementation((milliseconds) => {
    const deadline = new AbortController();
    deadlines.set(milliseconds, deadline);
    return deadline.signal;
  });
  spyOn(console, 'info').mockImplementation(() => undefined);
  const folder = temporaryDirectory('boat-upload-');
  mkdirSync(join(folder, 'scripts/boat'), { recursive: true });
  for (const name of [
    'evidence.tgz',
    'deleted.txt',
    'changed.json',
    'proof-environment',
    'backend-values.json',
    'scripts/boat/remote-verify.sh',
  ])
    writeFileSync(join(folder, name), '');
  // 30 s, and 1 s for each of its ten 256 kB.
  writeFileSync(join(folder, 'tree.tgz'), new Uint8Array(2_560_000));
  const run = { repository: folder, folder, bundle: false };
  /** The upload of a run whose first `stalls` PUTs, all of tree.tgz, last until the attempt's deadline. */
  const upload = async (stalls: number) => {
    let puts = 0;
    const lines: string[] = [];
    const client = boatClient('boat_secret', withinBudget, async (url, init) => {
      if (url.endsWith('/files/upload-url')) return Response.json({ url: 'https://box.example/upload' });
      if (++puts <= stalls) deadlines.get(40_000)?.abort();
      init?.signal?.throwIfAborted();
      return new Response(null, { status: 200 });
    });
    const context = {
      signal: new AbortController().signal,
      log: (line: string) => lines.push(line),
      wait: async () => undefined,
    };
    const machine = { id: 'bx_test', client, log: () => undefined };
    const outcome = await uploadRun(machine, run, context).then(() => 'uploaded', String);
    return { outcome, puts, lines };
  };
  const lines = ['The upload of tree.tgz took longer than 40 s; attempt 2 of 2 in 2 s.'];
  // tree.tgz twice, then the six other files once.
  expect(await upload(1)).toEqual({ outcome: 'uploaded', puts: 8, lines });
  const outcome = 'Error: The upload of tree.tgz took longer than 40 s.';
  expect(await upload(2)).toEqual({ outcome, puts: 2, lines });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, env: gitEnvironment(), encoding: 'utf8' });

/** A committed checkout with LF text, as this repository's .gitattributes keeps it, an executable and a link. */
function committedCheckout(): string {
  const workstation = temporaryDirectory('boat-tree-');
  git(workstation, 'init', '-q');
  mkdirSync(join(workstation, 'lib'));
  writeFileSync(join(workstation, '.gitattributes'), '* text=auto eol=lf\n');
  for (const name of ['kept', 'changed', 'deleted', 'staged'])
    writeFileSync(join(workstation, `lib/${name}.ts`), `export const name = '${name}';\n`);
  writeFileSync(join(workstation, 'lib/run.sh'), '#!/bin/sh\n', { mode: 0o755 });
  symlinkSync('kept.ts', join(workstation, 'lib/link.ts'));
  git(workstation, 'add', '.');
  git(workstation, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'x');
  return workstation;
}

const packed = (workstation: string) => treeFiles(workstation, changedSinceHead(workstation));

test('only the files that differ from HEAD travel, and the checkout they rebuild reads as changed where the workstation does', () => {
  const workstation = committedCheckout();
  writeFileSync(join(workstation, 'lib/changed.ts'), 'export const name = 1;\n');
  writeFileSync(join(workstation, 'lib/staged.ts'), 'export const name = 2;\n');
  git(workstation, 'add', 'lib/staged.ts');
  rmSync(join(workstation, 'lib/deleted.ts'));
  writeFileSync(join(workstation, 'lib/new.ts'), 'export const name = 3;\n');

  const tree = packed(workstation);
  expect(tree).toEqual({ files: ['lib/changed.ts', 'lib/new.ts', 'lib/staged.ts'] });
  const files = 'files' in tree ? tree.files : [];

  // The machine clones HEAD, unpacks the packed files over it and removes the deleted ones, as remote-verify.sh does.
  const folder = temporaryDirectory('boat-pack-');
  const machine = join(folder, 'machine');
  execFileSync('git', ['clone', '-q', workstation, machine], { env: gitEnvironment() });
  writeFileSync(join(folder, 'tree.list'), files.join('\0'));
  const version = execFileSync('tar', ['--version'], { encoding: 'utf8' });
  execFileSync('tar', tarPackArguments(version, join(folder, 'tree.tgz'), join(folder, 'tree.list')), {
    cwd: workstation,
  });
  execFileSync('tar', ['--extract', '--gzip', '--file', join(folder, 'tree.tgz')], { cwd: machine });
  rmSync(join(machine, 'lib/deleted.ts'));
  expect(rebuiltTreeProblem(changedSinceHead(workstation), changedSinceHead(machine))).toBeUndefined();
  for (const name of ['kept', 'changed', 'staged', 'new'])
    expect(readFileSync(join(machine, `lib/${name}.ts`), 'utf8')).toBe(
      readFileSync(join(workstation, `lib/${name}.ts`), 'utf8'),
    );
});

test('a file git reads as unchanged although it differs from HEAD keeps the run off Boat', () => {
  const hidden = (change: (workstation: string) => void) => {
    const workstation = committedCheckout();
    change(workstation);
    return packed(workstation);
  };
  const edit = (workstation: string) =>
    writeFileSync(join(workstation, 'lib/kept.ts'), 'export const name = 0;\n');
  // Each of these makes git read lib/kept.ts as unchanged, so the machine would check out HEAD's version.
  expect(
    hidden((workstation) => {
      edit(workstation);
      git(workstation, 'update-index', '--assume-unchanged', 'lib/kept.ts');
    }),
  ).toEqual({ hidden: 'lib/kept.ts' });
  expect(
    hidden((workstation) => {
      git(workstation, 'config', 'core.filemode', 'false');
      chmodSync(join(workstation, 'lib/kept.ts'), 0o755);
    }),
  ).toEqual({ hidden: 'lib/kept.ts' });
  // An untouched checkout with an executable and a link packs nothing.
  expect(packed(committedCheckout())).toEqual({ files: [] });
});

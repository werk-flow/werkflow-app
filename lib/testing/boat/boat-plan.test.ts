// Rule test: a plan that costs this workstation less than a Boat machine's upload and setup runs
// locally with one line saying so; type-aware lint and the browser groups still go to Boat.
import { expect, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { cheapLocalReason } from './boat-plan';
import { prepareAndRun, uncommittedReason } from './verify-on-boat';
import { temporaryDirectory } from '../temporary-directory';

const plan = (...runs: string[]) =>
  [
    'Verification change/local: 3 changed inputs since HEAD; 1 required groups.',
    'REUSE static:lint | Static gate | 12 proof inputs | passed 2026-11-08',
    ...runs.map((id) => `RUN   ${id} | Explicit selection | 9 proof inputs | no pass`),
  ].join('\n');

test('a plan that runs nothing never starts a machine', () => {
  expect(cheapLocalReason(plan(), () => undefined)).toContain('runs no group');
});

test('a plan with nothing left to run ends here, before a machine starts', async () => {
  const repository = temporaryDirectory('boat-plan-');
  mkdirSync(join(repository, 'scripts'));
  writeFileSync(join(repository, 'scripts', 'verify.ts'), `console.log(${JSON.stringify(plan())});\n`);
  const info = spyOn(console, 'info').mockImplementation(() => undefined);
  let starts = 0;
  try {
    const outcome = await prepareAndRun(
      ['--group', 'static:lint'],
      repository,
      'fake',
      new AbortController().signal,
      async () => {
        starts += 1;
        return 0;
      },
    );
    expect(outcome).toBeUndefined();
  } finally {
    info.mockRestore();
  }
  expect(starts).toBe(0);
});

test('a cheap plan that reads the drifted shared stack goes to Boat', () => {
  const drift = {
    stackOnly: ['another_branch'],
    treeOnly: ['only_here'],
    changed: [],
    unverified: [],
    unknownVersions: [],
  };
  const info = spyOn(console, 'info').mockImplementation(() => undefined);
  const readDrift = (found: typeof drift) => () => found;
  try {
    expect(cheapLocalReason(plan('sql:security'), readDrift(drift))).toBeUndefined();
    // No drift keeps the cheap plan here as before.
    expect(
      cheapLocalReason(
        plan('sql:security'),
        readDrift({ stackOnly: [], treeOnly: [], changed: [], unverified: [], unknownVersions: [] }),
      ),
    ).toBe('a single sql:security is cheaper here.');
  } finally {
    info.mockRestore();
  }
});

/**
 * A stand-in `scripts/verify.ts` in a fresh git checkout without a local stack, so packing refuses
 * before any Boat call. The first read adds `firstOnly`, later
 * reads do not, as when another agent classifies a failed run between two reads. `reads` counts them.
 */
function refusingRepository(
  firstOnly: string,
  output = 'RUN   golden:gg-00 | Explicit selection | 58 proof inputs | no pass since selection',
) {
  const repository = temporaryDirectory('boat-refused-');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repository });
  git('init', '-q');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'empty');
  mkdirSync(join(repository, 'scripts'));
  writeFileSync(
    join(repository, 'scripts', 'verify.ts'),
    [
      "import { existsSync, readFileSync, writeFileSync } from 'node:fs';",
      "const reads = existsSync('reads') ? Number(readFileSync('reads', 'utf8')) + 1 : 1;",
      "writeFileSync('reads', String(reads));",
      `console.log(${JSON.stringify(output)});`,
      `if (reads === 1) console.log(${JSON.stringify(firstOnly)});`,
    ].join('\n'),
  );
  // Committed, with the plan's counter and the workspace lock ignored as in the repository, so only
  // what a test adds differs from HEAD.
  writeFileSync(join(repository, '.git', 'info', 'exclude'), 'reads\n.agent-logs/\n');
  git('add', 'scripts');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'plan');
  return { repository, reads: () => Number(readFileSync(join(repository, 'reads'), 'utf8')) };
}

test('a plan refused for its evidence ends as a refusal: no machine, no group run here, the plan read once', async () => {
  const classify =
    'Classify the latest failed run of golden:gg-00 (2026-11-10T063533709Z-1a7986) first: bun run test:runs classify <run-key> <class> "<cause>" "<prevention>".';
  const { repository, reads } = refusingRepository(`[verify] refused: ${classify}`);
  const lines: unknown[] = [];
  const info = spyOn(console, 'info').mockImplementation((line: unknown) => {
    lines.push(line);
  });
  try {
    // An exit code ends scripts/verify.ts before it plans or runs anything here; undefined would run
    // the plan locally, which a second read no longer refuses, every heavy group included.
    expect(
      await prepareAndRun(
        ['--group', 'golden:gg-00'],
        repository,
        'boat_secret',
        new AbortController().signal,
      ),
    ).toBe(1);
  } finally {
    info.mockRestore();
  }
  expect(reads()).toBe(1);
  expect(lines).toEqual([
    `[verify] refused: ${classify}`,
    '[verify] Nothing ran: test:verify refuses this plan, here as on Boat. This is not a pass.',
  ]);
});

test("a Boat-only SQL measurement starts at ordinary priority and returns the machine's status", async () => {
  const { repository } = refusingRepository(
    '',
    'RUN   sql:security | Explicit selection | 9 proof inputs | missing or changed proof',
  );
  const sent: unknown[] = [];
  const outcome = await prepareAndRun(
    ['--group', 'sql:security', '--fresh', '--boat-sql-only'],
    repository,
    'fake',
    new AbortController().signal,
    async ({ args, use }) => {
      sent.push({ args, use });
      return 7;
    },
  );
  expect(outcome).toBe(7);
  expect(sent).toEqual([{ args: ['--group', 'sql:security', '--fresh'], use: 'other' }]);
});

// A 55-group verify outlived its machine on 2026-12-18 and brought no results back.
test('a plan too long for one Boat machine is refused before a machine starts', async () => {
  const run = (index: number) => `RUN   audit:visual-${index} | Explicit selection | 788 proof inputs | x`;
  const { repository } = refusingRepository(Array.from({ length: 100 }, (_, index) => run(index)).join('\n'));
  const info = spyOn(console, 'info').mockImplementation(() => undefined);
  let starts = 0;
  try {
    expect(
      await prepareAndRun(
        ['--group', 'audit:visual'],
        repository,
        'fake',
        new AbortController().signal,
        async () => {
          starts += 1;
          return 0;
        },
      ),
    ).toBe(1);
  } finally {
    info.mockRestore();
  }
  expect(starts).toBe(0);
});

test('a tree that differs from HEAD goes to no Boat machine: Boat runs only committed trees', async () => {
  const { repository, reads } = refusingRepository('');
  writeFileSync(join(repository, 'edited.ts'), 'export {};\n');
  const lines: unknown[] = [];
  const info = spyOn(console, 'info').mockImplementation((line: unknown) => {
    lines.push(line);
  });
  let outcome;
  try {
    outcome = await prepareAndRun(
      ['--group', 'golden:gg-00'],
      repository,
      'boat_secret',
      new AbortController().signal,
    );
  } finally {
    info.mockRestore();
  }
  expect(outcome).toEqual({
    unavailable:
      "Boat runs only committed trees, and 1 paths differ from HEAD, such as edited.ts. Commit, then run the same command again. A full test:verify waits until the PR's reviews are done.",
  });
  expect(reads()).toBe(1);
  expect(lines).toEqual([]);
  expect(uncommittedReason([])).toBeUndefined();
});

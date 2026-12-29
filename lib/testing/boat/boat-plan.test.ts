// Rule test: a plan that costs this workstation less than a Boat machine's upload and setup runs
// locally with one line saying so; type-aware lint and the browser groups still go to Boat.
import { expect, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { cheapLocalReason, cheapPlanReason } from './boat-plan';
import { prepareAndRun, runOnBoat, uncommittedReason, verifyOnBoat } from './verify-on-boat';
import { boatArguments } from './boat-arguments';
import { temporaryDirectory } from '../temporary-directory';

const plan = (...runs: string[]) =>
  [
    'Verification change/local: 3 changed inputs since HEAD; 1 required groups.',
    'REUSE static:lint | Static gate | 12 proof inputs | passed 2026-11-08',
    ...runs.map((id) => `RUN   ${id} | Explicit selection | 9 proof inputs | no pass`),
  ].join('\n');

test('a single SQL or static group other than lint stays local; lint, the unit suite and browser groups go to Boat', () => {
  expect(cheapPlanReason(plan('sql:security'))).toBe('a single sql:security is cheaper here.');
  expect(cheapPlanReason(plan('static:typecheck'))).toBe('a single static:typecheck is cheaper here.');
  // Lint is the largest local load; the unit suite, ui:contracts and every browser group outlast Boat's setup.
  for (const id of [
    'static:lint',
    'unit:all',
    'ui:contracts',
    'golden:p1-01',
    'audit:lab:office',
    'canary:security',
  ])
    expect(cheapPlanReason(plan(id)), id).toBeUndefined();
});

test('a machine that refuses the whole type check sends every plan with one to Boat', () => {
  const none = () => undefined;
  expect(cheapLocalReason(plan('static:typecheck'), none, true)).toBeUndefined();
  expect(cheapLocalReason(plan('sql:security', 'static:typecheck'), none, true)).toBeUndefined();
  expect(cheapLocalReason(plan('static:format'), none, true)).toBe('a single static:format is cheaper here.');
});

test('SQL groups with at most one other cheap group stay local, and a plan that runs nothing never starts a machine', () => {
  expect(cheapPlanReason(plan('sql:security', 'sql:record-numbers', 'static:typecheck'))).toBe(
    '2 SQL groups and static:typecheck are cheaper here.',
  );
  expect(cheapPlanReason(plan('sql:security', 'sql:record-numbers'))).toBe('2 SQL groups are cheaper here.');
  expect(cheapPlanReason(plan())).toBe('the plan runs no group, which is cheaper here.');
  // Two groups that each take a minute, or any group that is not cheap, go to Boat.
  expect(cheapPlanReason(plan('static:typecheck', 'static:format'))).toBeUndefined();
  expect(cheapPlanReason(plan('sql:security', 'static:lint'))).toBeUndefined();
});

test('a cheap plan that reads the drifted shared stack goes to Boat with one line naming the drift', () => {
  const drift = {
    stackOnly: ['another_branch'],
    treeOnly: ['only_here'],
    changed: [],
    unverified: [],
    unknownVersions: [],
  };
  const lines: unknown[] = [];
  const info = spyOn(console, 'info').mockImplementation((line: unknown) => {
    lines.push(line);
  });
  let reads = 0;
  const readDrift = (found: typeof drift | undefined) => () => {
    reads++;
    return found;
  };
  try {
    expect(cheapLocalReason(plan('sql:security'), readDrift(drift))).toBeUndefined();
    expect(cheapLocalReason(plan('sql:security', 'static:typecheck'), readDrift(drift))).toBeUndefined();
    expect(reads).toBe(2);
    // No drift, or a stack that cannot be read, keeps the cheap plan here as before.
    expect(cheapLocalReason(plan('sql:security'), readDrift(undefined))).toBe(
      'a single sql:security is cheaper here.',
    );
    expect(
      cheapLocalReason(
        plan('sql:security'),
        readDrift({ stackOnly: [], treeOnly: [], changed: [], unverified: [], unknownVersions: [] }),
      ),
    ).toBe('a single sql:security is cheaper here.');
    expect(reads).toBe(4);
    // A plan that never reads the stack, or one that goes to Boat anyway, never reads the ledger.
    expect(cheapLocalReason(plan('static:typecheck'), readDrift(drift))).toBe(
      'a single static:typecheck is cheaper here.',
    );
    expect(cheapLocalReason(plan('golden:p1-01'), readDrift(drift))).toBeUndefined();
    expect(reads).toBe(4);
  } finally {
    info.mockRestore();
  }
  const line =
    "[verify] The shared stack's migrations drift from this tree's: 1 migrations only on the shared stack (another_branch), 1 only in this tree (only_here). Boat runs the plan on a fresh stack at this tree's migrations.";
  expect(lines).toEqual([line, line]);
});

test('a cheap plan prints its reason and runs locally before anything is packed or a machine starts', async () => {
  const repository = temporaryDirectory('boat-plan-');
  mkdirSync(join(repository, 'scripts'));
  writeFileSync(
    join(repository, 'scripts', 'verify.ts'),
    "console.log('RUN   sql:security | Explicit selection | 9 proof inputs | no pass');\n",
  );
  const lines: unknown[] = [];
  const info = spyOn(console, 'info').mockImplementation((line: unknown) => {
    lines.push(line);
  });
  try {
    // The repository is no git checkout and the key is fake: a pack or a Boat call would fail loudly.
    expect(
      await prepareAndRun(
        ['--group', 'sql:security'],
        repository,
        'boat_secret',
        new AbortController().signal,
      ),
    ).toBeUndefined();
  } finally {
    info.mockRestore();
  }
  expect(lines).toEqual(['[verify] Running locally: a single sql:security is cheaper here.']);
});

/**
 * A stand-in `scripts/verify.ts` in a fresh git checkout without a local stack, so packing refuses
 * before any Boat call. The first read adds `firstOnly`, later
 * reads do not, as when another agent classifies a failed run between two reads. `reads` counts them.
 */
function refusingRepository(
  firstOnly: string,
  output = 'RUN   golden:gg-00 | Explicit selection | 58 proof inputs | no pass since selection',
  status = 0,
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
      `process.exitCode = ${status};`,
    ].join('\n'),
  );
  // Committed, with the plan's counter and the workspace lock ignored as in the repository, so only
  // what a test adds differs from HEAD.
  writeFileSync(join(repository, '.git', 'info', 'exclude'), 'reads\n.agent-logs/\n');
  git('add', 'scripts');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'plan');
  return { repository, reads: () => Number(readFileSync(join(repository, 'reads'), 'utf8')) };
}

const sqlArgs = ['--group', 'sql:security', '--fresh', '--boat-sql-only'];
const sqlRun = 'RUN   sql:security | Explicit selection | 9 proof inputs | missing or changed proof';

test('a missing or unusable key leaves Boat-only SQL unavailable before planning', async () => {
  for (const key of [{ kind: 'absent' }, { kind: 'unusable', reason: 'expired' }] as const) {
    const result = await verifyOnBoat(sqlArgs, '/nowhere', {}, () => key);
    expect(typeof result === 'object' && result.unavailable).toContain(
      key.kind === 'absent' ? 'no Boat key' : 'expired',
    );
  }
});

test('Boat-only SQL sends the fresh group without the workstation flag at ordinary priority and returns the remote status', async () => {
  const { repository } = refusingRepository('', sqlRun);
  const sent: unknown[] = [];
  for (const result of [0, 7, { unavailable: 'transfer failed' }]) {
    const outcome = await prepareAndRun(
      sqlArgs,
      repository,
      'fake',
      new AbortController().signal,
      async ({ args, use }) => {
        sent.push({ args, use });
        return result;
      },
    );
    expect(outcome).toEqual(result);
  }
  expect(sent).toEqual(Array(3).fill({ args: ['--group', 'sql:security', '--fresh'], use: 'other' }));
});

test('Boat-only SQL stops on a failed, refused, missing, reused, extra or mismatched plan without replanning', async () => {
  for (const [output, status] of [
    [sqlRun, 2],
    [sqlRun + '\n[verify] refused: classify first', 0],
    ['', 0],
    ['RUN   sql:security', 0],
    [sqlRun.replace('RUN', 'REUSE'), 0],
    [sqlRun + '\nREUSE static:lint | prior proof', 0],
    [sqlRun + '\n' + sqlRun, 0],
    [sqlRun.replace('sql:security', 'sql:other'), 0],
    [sqlRun.replace('sql:security', 'unit:all'), 0],
    [sqlRun.replace('sql:security', 'audit:performance'), 0],
  ] as const) {
    const { repository, reads } = refusingRepository('', output, status);
    const result = await prepareAndRun(
      sqlArgs,
      repository,
      'fake',
      new AbortController().signal,
      async () => 77,
    );
    expect(result, output).toBe(1);
    expect(reads()).toBe(1);
  }
});

test('a valid Boat-only SQL plan still needs a committed tree', async () => {
  const { repository } = refusingRepository('', sqlRun);
  writeFileSync(join(repository, 'edited.ts'), 'export {};\n');
  const result = await prepareAndRun(
    sqlArgs,
    repository,
    'fake',
    new AbortController().signal,
    async () => 77,
  );
  expect(typeof result === 'object' && result.unavailable).toContain('only committed trees');
});

test('Boat-only SQL refuses a document added between planning and packing', async () => {
  const { repository } = refusingRepository('', sqlRun);
  const outcome = await prepareAndRun(sqlArgs, repository, 'fake', new AbortController().signal, (input) => {
    // The workspace lock allows documentation edits. This fixture has no stack, so even a broken
    // guard stops in the packer at the environment check, before any machine request.
    writeFileSync(join(repository, 'README.md'), 'unfinished');
    return runOnBoat(input);
  });
  expect(typeof outcome === 'object' && outcome.unavailable).toContain('only committed trees');
  expect(typeof outcome === 'object' && outcome.unavailable).toContain('README.md');
});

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

// A 55-group verify outlived its machine on 2026-12-18 and brought no results back.
test('a plan too long for one Boat machine is refused before a machine starts', async () => {
  const run = (index: number) => `RUN   audit:visual-${index} | Explicit selection | 788 proof inputs | x`;
  const { repository } = refusingRepository(Array.from({ length: 100 }, (_, index) => run(index)).join('\n'));
  const lines: unknown[] = [];
  const info = spyOn(console, 'info').mockImplementation((line: unknown) => {
    lines.push(line);
  });
  try {
    expect(
      await prepareAndRun(
        ['--group', 'audit:visual'],
        repository,
        'boat_secret',
        new AbortController().signal,
      ),
    ).toBe(1);
  } finally {
    info.mockRestore();
  }
  expect(String(lines[0])).toMatch(
    /^\[verify\] refused: the plan is too long for Boat: its \d+ groups need about \d+\.\d h/,
  );
});

test('a full disk on this workstation refuses only here, so the plan still goes to Boat', async () => {
  const { repository } = refusingRepository(
    '[verify] refused on this machine: Only 2.0 GB is available for browser evidence; keep at least 20 GB free.',
  );
  const lines: unknown[] = [];
  const info = spyOn(console, 'info').mockImplementation((line: unknown) => {
    lines.push(line);
  });
  try {
    // The Boat route packs the run first; without a local stack, packing refuses: Boat unavailable.
    const outcome = await prepareAndRun(
      ['--group', 'golden:gg-00'],
      repository,
      'boat_secret',
      new AbortController().signal,
    );
    expect(typeof outcome === 'object' && 'unavailable' in outcome).toBe(true);
  } finally {
    info.mockRestore();
  }
  expect(lines).toEqual([]);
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

test("a workstation's worker count reaches the Boat machine, which reads none of its environment", () => {
  expect(boatArguments(['--group', 'audit:visual'], { WERKFLOW_VERIFY_JOBS: '1' })).toEqual([
    '--group',
    'audit:visual',
    '--jobs',
    '1',
  ]);
  expect(boatArguments(['--jobs', '2'], { WERKFLOW_VERIFY_JOBS: '1' })).toEqual(['--jobs', '2']);
  expect(boatArguments(['--fresh'], {})).toEqual(['--fresh']);
});

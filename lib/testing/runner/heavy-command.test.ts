// Rule test: a whole-repository tsc, a type-aware eslint and `next build` run only through a
// command that waits for a heavy slot or room (lib/testing/runner/heavy-slot.ts) or on Boat; a direct run is refused
// with the sanctioned command.
// check:changed scans **/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ESLint } from 'eslint';
import { z } from 'zod';
import {
  BROAD_LINT_FILES,
  heavyCommandRefusal,
  lintedFileCount,
  lintLanes,
  lintRuns,
  WHOLE_LINT_PARTS,
  withHeavyNodeHeap,
} from './heavy-command';
import { START_COST } from './machine-room';
import { temporaryDirectory } from '../temporary-directory';

const repositoryRoot = resolve(import.meta.dir, '../../..');
const refusal = (command: string) => heavyCommandRefusal(command, repositoryRoot);

test('a whole-repository type check is refused through every launcher, prefix and chain', () => {
  const passed = [
    'tsc --noEmit',
    'tsc',
    'tsc --noEmit -p tsconfig.json',
    'tsc --noEmit -p .',
    `tsc -p ${repositoryRoot}/tsconfig.json`,
    `tsc --project=${repositoryRoot}`,
    'tsc --build',
    'tsc --explainFiles --noEmit',
    'tsgo --noEmit',
    'bunx tsc --noEmit',
    'bunx --bun tsc --noEmit',
    'bun x tsc --noEmit',
    'bun run tsc --noEmit',
    'npx tsc --noEmit',
    'npx -y tsc --noEmit',
    'pnpm exec tsc --noEmit',
    './node_modules/.bin/tsc --noEmit',
    `${repositoryRoot}/node_modules/.bin/tsc --noEmit`,
    'node node_modules/typescript/bin/tsc --noEmit',
    'node --max-old-space-size=8192 node_modules/typescript/bin/tsc --noEmit',
    'node node_modules/typescript7/bin/tsc --noEmit --incremental false',
    'NODE_OPTIONS=--max-old-space-size=8192 tsc --noEmit',
    'env NODE_OPTIONS=--max-old-space-size=8192 npx tsc -p .',
    'timeout 600 bunx tsc --noEmit',
    'timeout -k 10 600 tsc --noEmit',
    'nice -n 10 tsc --noEmit',
    'time tsc --noEmit',
    'git status && tsc --noEmit',
    'bun install; tsc --noEmit 2>&1 | tail -20',
    'git diff --stat || bunx tsc --noEmit > /dev/null',
    '(cd lib && cd .. && tsc --noEmit)',
    // TypeScript finds the root tsconfig.json from a subfolder.
    'cd lib/testing && tsc --noEmit',
    `cd ${repositoryRoot} && bunx tsc --noEmit`,
    // A subshell's cd does not reach the commands after it.
    '(cd /home && pwd); tsc --noEmit',
    'bash -lc "tsc --noEmit"',
    "sh -c 'bunx tsc --noEmit | head'",
    'echo "$(tsc --noEmit)"',
  ].filter((command) => !refusal(command)?.includes('bun run typecheck'));
  expect(passed).toEqual([]);
});

test('a direct type-aware lint is refused in a checkout, whether it names the repository or one file', () => {
  const passed = [
    'eslint',
    'eslint .',
    'eslint ./',
    'bunx eslint .',
    'npx eslint --max-warnings 0 lib',
    './node_modules/.bin/eslint components',
    'node node_modules/eslint/bin/eslint.js .',
    'CI=1 eslint lib tests scripts',
    'eslint --max-warnings 0 lib tests scripts playwright*.config.ts',
    'eslint --no-warn-ignored --rule {} lib tests scripts playwright*.config.ts -f unix',
    'eslint lib tests scripts playwright*.config.ts -f json -o ~/scratch/hyg.json',
    'eslint components/auftraege lib',
    'git diff --name-only && eslint . --cache',
    'bash -c "eslint ."',
    // eslint expands braces and `**`, which a git pathspec does not.
    'eslint "lib/**/*.{ts,tsx}"',
    "bunx eslint './components/**/*.tsx'",
    'cd components && eslint .',
    'cd lib && eslint "../components/**/*.tsx"',
    `eslint "${repositoryRoot}/components/**/*.tsx"`,
    // The targeted lints agents ran most often (werk-flow/werkflow-planning#94). They cannot wait for room.
    'eslint lib/testing/runner/heavy-slot.ts',
    'eslint --max-warnings 0 --no-warn-ignored components/ui/button.tsx lib/security/shell-words.ts',
    'bunx eslint lib/testing/runner',
    'cd lib/testing/runner && eslint .',
    'eslint $(git diff --name-only | grep -E "\\.(ts|tsx)$")',
    // werk-flow/werkflow-app#1473: beside a Next build on the PC.
    'bunx eslint lib/testing/drift components/auftraege/billing',
    'git diff --name-only -z | xargs -0 bunx eslint',
    'git diff --name-only | xargs --max-args 20 bunx eslint',
    'git diff --name-only -z | xargs -0n 20 bunx eslint',
    'cat lib/time.ts | bunx eslint --stdin --stdin-filename lib/time.ts',
    "git diff --name-only | xargs -n 20 -I {} sh -c 'bunx eslint {}'",
  ].filter((command) => !refusal(command)?.includes('bun run test:verify --group static:lint'));
  expect(passed).toEqual([]);
  expect(lintedFileCount(['components'], repositoryRoot)).toBeGreaterThan(BROAD_LINT_FILES);
  expect(heavyCommandRefusal('tsc --noEmit', resolve(repositoryRoot, 'lib'))).toContain('bun run typecheck');
  // A subshell's cd may reach the repository root from a small folder, and after a
  // subshell a relative cd may start from the folder before it.
  const runner = resolve(repositoryRoot, 'lib/testing/runner');
  expect(heavyCommandRefusal('(cd ../../.. && eslint .)', runner)).toContain('static:lint');
  // `bun run lint` starts in the root, where `.` is the whole repository.
  expect(heavyCommandRefusal('eslint .', runner)).toContain('from the repository root');
  expect(heavyCommandRefusal('(cd /tmp && pwd); cd ../../.. && eslint .', runner)).toContain('static:lint');
});

test('a direct Next build is refused, with the recorded build in its place', () => {
  const passed = [
    'next build',
    'bunx next build',
    'npx next build --debug',
    'bun run next build',
    'node node_modules/next/dist/bin/next build',
    'NODE_ENV=production next build',
    'rm -rf /home/x/.next && next build',
  ].filter((command) => !refusal(command)?.includes('bun run test:server'));
  expect(passed).toEqual([]);
});

test('the package scripts, check:changed, test:verify and the heavy wrapper take a slot and pass', () => {
  const refused = [
    'bun run typecheck',
    'bun run lint',
    'bun run lint components/ui/button.tsx',
    'bun run build',
    'bun run check:changed',
    'bun run test:verify --group static:typecheck,static:lint',
    'bun run test:server local',
    'npm run typecheck',
    'bun scripts/heavy.ts -- tsc --noEmit',
    'bun scripts/heavy.ts -- node node_modules/typescript/bin/tsc --explainFiles',
    'bun scripts/heavy.ts -- bash -c "eslint ."',
    'bun scripts/lint.ts lib',
  ].filter((command) => refusal(command) !== undefined);
  expect(refused).toEqual([]);
});

test('targeted type checks, information flags and mentions as data pass', () => {
  const refused = [
    'eslint --version',
    'git diff --name-only | xargs prettier --check',
    'tsc --version',
    'bunx tsc --showConfig',
    'tsc --help',
    'tsc -p ~/scratch/drift-b47/tsconfig.json',
    'tsc --noEmit lib/time.ts',
    'next dev',
    'grep -rn "tsc --noEmit" docs',
    'rg "next build" scripts',
    'echo "eslint . would be refused"',
    'git commit -m "tsc --noEmit is refused"',
    "cat > note.md <<'EOF'\ntsc --noEmit\nnext build\nEOF",
  ].filter((command) => refusal(command) !== undefined);
  expect(refused).toEqual([]);
});

// werk-flow/werkflow-app#1644: a session on Windows ran two of these beside a type check, and the PC
// stalled for half an hour. The commands are the ones it sent.
test('a speech-to-text model is refused outside a heavy slot, also through wsl.exe and a shell script file', () => {
  const folder = temporaryDirectory('werkflow-speech-');
  mkdirSync(join(folder, 'setup'));
  writeFileSync(
    join(folder, 'setup/tr.py'),
    'import sys,time\nfrom faster_whisper import WhisperModel, BatchedInferencePipeline\n',
  );
  writeFileSync(join(folder, 'setup/cut.py'), 'import wave\n# faster_whisper reads the cut file\n');
  const start =
    'nice -n 12 venv/bin/python -I setup/tr.py dl/a.wav transcript 2>&1 | tail -5; wc transcript.txt';
  writeFileSync(join(folder, 'job.sh'), `cd ${folder}\nHF_HUB_OFFLINE=1 ${start}\n`);
  const passed = [
    `cd ${folder} && ${start}`,
    `MSYS_NO_PATHCONV=1 wsl.exe bash -lc 'cd ${folder} && ${start}'`,
    `wsl.exe bash -l ${folder}/job.sh`,
    `wsl -d Ubuntu -e bash ${folder}/job.sh`,
    `wsl.exe "cd ${folder} && ${start}"`,
    `wsl.exe --cd ${folder} python3 setup/tr.py a.wav`,
    `wsl --cd=${folder} -e bash job.sh`,
    `bash ${folder}/job.sh`,
    `python3 ${folder}/setup/tr.py a.wav`,
    'python3 -c "import whisper; whisper.load_model(\'small\')"',
    'python3 -m whisper a.wav',
    'whisper-ctranslate2 a.wav --model small',
  ].filter((command) => !refusal(command)?.includes('scripts/heavy.ts -- <command>'));
  expect(passed).toEqual([]);
  const refused = [
    `cd ${folder} && bun ~/code/werkflow-app/scripts/heavy.ts -- ${start}`,
    `python3 -I ${folder}/setup/cut.py`,
    `python3 ${folder}/setup/missing.py`,
    `bash ${folder}/missing.sh`,
    // The command replaces the script before it runs it; the file on disk is the old one.
    `cat > ${folder}/setup/tr.py <<'EOF'\nprint(1)\nEOF\npython3 ${folder}/setup/tr.py`,
    `echo true > ${folder}/job.sh; wsl.exe bash -lc 'bash ${folder}/job.sh'`,
    `wsl.exe bash -c 'echo true > ${folder}/job.sh'; wsl.exe bash ${folder}/job.sh`,
    'python3 -m venv venv',
    'whisper --help',
    'python3 -m whisper --help',
    'command -v whisper || pip install openai-whisper',
    'grep -rn faster_whisper setup/tr.py',
  ].filter((command) => refusal(command) !== undefined);
  expect(refused).toEqual([]);
});

test('a type check sent through wsl.exe or a shell script file is refused like a direct one', () => {
  const script = join(temporaryDirectory('werkflow-heavy-script-'), 'check.sh');
  writeFileSync(script, `cd ${repositoryRoot}\nbunx tsc --noEmit\n`);
  const passed = [
    `wsl.exe bash -lc 'cd ${repositoryRoot} && bunx tsc --noEmit'`,
    `wsl.exe -e bash -l ${script}`,
    `bash ${script}`,
    `bash -euo pipefail ${script}`,
    // An append keeps the heavy command.
    `echo '# note' >> ${script}; bash ${script}`,
    `echo '# note' | tee -a ${script}; bash ${script}`,
  ].filter((command) => !refusal(command)?.includes('bun run typecheck'));
  expect(passed).toEqual([]);
  const refused = [
    // Checks the syntax and runs nothing.
    `bash -n ${script}`,
    // The command replaces the script before it runs it; the file on disk is the old one.
    `cat > ${script} <<'EOF'\nbun run typecheck\nEOF\nbash ${script}`,
    `echo 'bun run typecheck' | tee ${script} && bash ${script}`,
  ].filter((command) => refusal(command) !== undefined);
  expect(refused).toEqual([]);
  // A function definition is no subshell, so the script's cd holds.
  writeFileSync(
    script,
    `log() { echo "$1"; }\ncd ${temporaryDirectory('werkflow-other-')}\nbunx tsc --noEmit\n`,
  );
  expect(refusal(`bash ${script}`)).toBeUndefined();
});

test('on Windows the hook in WSL judges the call, and only its refusal counts', async () => {
  // Loaded at run time, so on a base without it this test fails instead of the import.
  const { refusalInWsl } = await import('./heavy-command');
  const asked: { command: string; input: string }[] = [];
  const answer = (status: number | null, stderr: string, sent = 'wsl.exe bash -l job.sh') =>
    refusalInWsl(sent, '{"tool_name":"Bash"}', (command, _args, input) => {
      asked.push({ command, input });
      return { status, stderr };
    });
  // A command that never reaches WSL does not wait for its answer.
  expect(answer(2, 'Refused: a reason\n', 'git status')).toBeUndefined();
  expect(asked).toEqual([]);
  expect(answer(2, 'Refused: a reason\n')).toBe('Refused: a reason');
  expect(answer(0, '')).toBeUndefined();
  expect(answer(127, 'bun: not found')).toBeUndefined();
  expect(answer(null, '')).toBeUndefined();
  expect(asked[0]).toEqual({ command: 'wsl.exe', input: '{"tool_name":"Bash"}' });
});

test('outside a WerkFlow checkout a plain tsc and eslint pass', () => {
  const folder = temporaryDirectory('werkflow-heavy-command-');
  expect(heavyCommandRefusal('tsc --noEmit', folder)).toBeUndefined();
  expect(heavyCommandRefusal('eslint .', folder)).toBeUndefined();
  expect(refusal(`cd ${folder} && tsc --noEmit`)).toBeUndefined();
  expect(refusal(`bash -c "cd ${folder} && tsc --noEmit"`)).toBeUndefined();
  // Inside a nested shell, its cd stays there.
  expect(refusal(`bash -c "cd ${folder}" && tsc --noEmit`)).toContain('bun run typecheck');
});

test('the hook refuses with exit 2 and the reason, and passes a sanctioned call', () => {
  const run = (command: string) =>
    spawnSync(process.execPath, [resolve(repositoryRoot, '.claude/hooks/refuse-heavy-commands.ts')], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: repositoryRoot }),
      encoding: 'utf8',
    });
  const refused = run('bunx tsc --noEmit');
  expect(refused.status).toBe(2);
  expect(refused.stderr).toContain('bun run typecheck');
  expect(run('bun run typecheck').status).toBe(0);
});

// The guard lets the package scripts through because they take a slot themselves.
test('bun run typecheck, lint, build and a broad test:unit take a heavy slot', () => {
  const scripts = z
    .object({ scripts: z.record(z.string(), z.string()) })
    .parse(JSON.parse(readFileSync(resolve(repositoryRoot, 'package.json'), 'utf8'))).scripts;
  expect(scripts.typecheck).toStartWith('bun scripts/heavy.ts -- ');
  expect(scripts.lint).toBe('bun scripts/lint.ts');
  expect(scripts.build).toBe('bun scripts/build.ts');
  expect(readFileSync(resolve(repositoryRoot, 'scripts/build.ts'), 'utf8')).toContain(
    'await acquireHeavySlot(',
  );
  expect(readFileSync(resolve(repositoryRoot, 'scripts/lint.ts'), 'utf8')).toContain('runInHeavySlot(');
  // Only for a run of many convention tests (unit-run-weight.ts).
  expect(scripts['test:unit']).toBe('bun scripts/run-unit-tests.ts');
  expect(readFileSync(resolve(repositoryRoot, 'scripts/run-unit-tests.ts'), 'utf8')).toContain(
    "if (isBroadUnitRun(selected)) (await acquireHeavySlot('test:unit'))?.enterUnitPhase();",
  );
});

// Node's default heap follows the machine's memory: a 6 GiB runner ran out of memory linting a tree
// a 16 GB runner passed. Lint and build set the heap themselves, so no runner has to.
test('lint and build fix their Node heap instead of inheriting the machine default', () => {
  expect(withHeavyNodeHeap(undefined)).toBe('--max-old-space-size=4096');
  expect(withHeavyNodeHeap('--enable-source-maps')).toBe('--enable-source-maps --max-old-space-size=4096');
  for (const script of ['scripts/lint.ts', 'scripts/build.ts'])
    expect([
      script,
      readFileSync(resolve(repositoryRoot, script), 'utf8').includes(
        'withHeavyNodeHeap(process.env.NODE_OPTIONS',
      ),
    ]).toEqual([script, true]);
});

// next build's TypeScript step checks the whole repository in Node and needed 5.13 GB on 2026-12-18.
test('next build runs under its own heap, above the lint heap and inside a heavy slot', async () => {
  // Loaded at run time, so on a base without the constant the assertions fail instead of the import.
  const { NEXT_BUILD_HEAP_MB } = await import('./heavy-command');
  expect(NEXT_BUILD_HEAP_MB).toBeGreaterThan(4096);
  expect(NEXT_BUILD_HEAP_MB * 1024 * 1024).toBeLessThan(START_COST.heavy);
  expect(readFileSync(resolve(repositoryRoot, 'scripts/build.ts'), 'utf8')).toContain(
    'withHeavyNodeHeap(process.env.NODE_OPTIONS, NEXT_BUILD_HEAP_MB)',
  );
  // The hosted build (vercel.json buildCommand) runs next build with the same heap.
  expect(readFileSync(resolve(repositoryRoot, 'vercel.json'), 'utf8')).toContain(
    `"buildCommand": "NODE_OPTIONS=--max-old-space-size=${NEXT_BUILD_HEAP_MB} next build"`,
  );
});

// One type-aware eslint process over the whole repository reached 3.8 GiB live of its 4 GiB heap.
test('a whole-repository lint runs in parts under a lower heap ceiling; any other lint runs once', () => {
  const whole = lintRuns(['--fix']);
  expect(whole.heapMb).toBe(3072);
  expect(whole.runs.length).toBe(WHOLE_LINT_PARTS.length);
  expect(whole.runs[0]).toEqual(['--fix', 'lib', '--ignore-pattern', 'lib/[g-z]*']);
  expect(lintRuns([]).runs.length).toBe(WHOLE_LINT_PARTS.length);
  // A formatter, an output file, a warning limit, own ignores or stdin keep eslint's one-run meaning.
  for (const args of [['components'], ['-f', 'json'], ['--max-warnings', '5'], ['--no-ignore'], ['--stdin']])
    expect([args, lintRuns(args)]).toEqual([args, { runs: [args], heapMb: 4096 }]);
});

test('CI lints two parts at a time, a shared machine one', () => {
  expect(lintLanes({ CI: 'true' })).toBe(2);
  expect(lintLanes({})).toBe(1);
});

test('every path falls into exactly one part of a whole-repository lint', async () => {
  const parts = await Promise.all(
    WHOLE_LINT_PARTS.map(async ({ paths, ignores }) => {
      const eslint = new ESLint({
        cwd: repositoryRoot,
        // No configuration file: only the part's ignore patterns decide.
        overrideConfigFile: true,
        overrideConfig: { files: ['**/*.ts'] },
        ignorePatterns: [...ignores],
      });
      return async (path: string) =>
        paths.some((root) => root === '.' || path.startsWith(`${root}/`)) &&
        !(await eslint.isPathIgnored(path));
    }),
  );
  const paths = [
    'lib/ai/model.ts',
    'lib/f-last.ts',
    'lib/g-first/index.ts',
    'lib/m-last.ts',
    'lib/n-first/index.ts',
    'lib/s-last.ts',
    'lib/t-first/index.ts',
    'lib/time-tracking/helpers.ts',
    'lib/testing/runner/heavy-command.ts',
    'lib/_example.ts',
    'lib/2fa/login.ts',
    'lib/API/index.ts',
    'tests/golden/start.spec.ts',
    'components/k-last.ts',
    'components/l-first/index.ts',
    'components/_example.ts',
    'apps/mobile/components/shared.ts',
    'components/lib/shared.ts',
    'components/tests/shared.ts',
    'scripts/lint.ts',
    'proxy.ts',
  ];
  const owners = await Promise.all(
    paths.map(async (path) => [
      path,
      (await Promise.all(parts.map((inPart) => inPart(path)))).filter(Boolean).length,
    ]),
  );
  expect(owners).toEqual(paths.map((path) => [path, 1]));
});

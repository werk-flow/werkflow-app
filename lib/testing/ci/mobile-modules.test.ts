// The host tests of the phone app's native modules (.github/workflows/mobile.yml): the whole phone
// run tests every module, a run of one platform only what differs from main.
import { afterAll, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { readWorkflow } from '../ci-workflow';

const STEP = 'Test the native modules on the host';
const JOBS = [
  {
    job: 'android',
    platform: 'android',
    check: { dictation: 'check-android.sh', insertion: 'check-android.py' },
  },
  { job: 'ios-device', platform: 'ios', check: { dictation: 'check-ios.sh', insertion: 'check-ios.sh' } },
] as const;

const folder = mkdtempSync(join(tmpdir(), 'mobile-modules-'));
afterAll(() => rmSync(folder, { recursive: true }));

function script(path: string, body: string): void {
  const file = join(folder, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `#!/bin/bash\n${body}\n`);
  chmodSync(file, 0o755);
}

// `git diff --quiet` ends with 1 for a difference and with 128 when it cannot compare.
script('bin/git', 'case "$1 ${!#}" in fetch*) ;; "diff $CHANGED") exit 1 ;; *) exit "${DIFF:-0}" ;; esac');
script('bin/python3', 'exec bash "$@"');
for (const { check } of JOBS) {
  script(
    `apps/mobile/modules/dictation/tests/${check.dictation}`,
    'echo "dictation $FAIL"; exit "${FAIL:-0}"',
  );
  script(`apps/mobile/modules/text-insertion/tests/${check.insertion}`, 'echo insertion');
}

const workflow = readWorkflow('mobile.yml');
const run = (job: string, env: Record<string, string>) => {
  const { passed, output } = workflow.runStep(job, STEP, {
    cwd: folder,
    env: {
      PATH: `${join(folder, 'bin')}:${process.env.PATH ?? ''}`,
      JAVA_HOME_21_X64: join(folder, 'jdk'),
      ANDROID_HOME: join(folder, 'sdk'),
      CHANGED: '',
      FAIL: '',
      ...env,
    },
  });
  return {
    passed,
    ran: output
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  };
};

for (const { job, platform } of JOBS) {
  test(`${job}: the whole phone run tests both modules`, () => {
    expect(run(job, { PLATFORM: '' })).toEqual({ passed: true, ran: ['dictation', 'insertion'] });
  });

  test(`${job}: a run of one platform tests only the module that changed`, () => {
    expect(run(job, { PLATFORM: platform })).toEqual({ passed: true, ran: [] });
    expect(run(job, { PLATFORM: platform, CHANGED: 'dictation' }).ran).toEqual(['dictation']);
    expect(run(job, { PLATFORM: platform, CHANGED: 'text-insertion' }).ran).toEqual(['insertion']);
  });

  test(`${job}: a comparison that fails tests both, and a failed test fails the job`, () => {
    expect(run(job, { PLATFORM: platform, DIFF: '128' }).ran).toEqual(['dictation', 'insertion']);
    expect(run(job, { PLATFORM: '', FAIL: '1' }).passed).toBe(false);
  });

  test(`${job}: the step gets the platform the caller named and runs behind a failed flow too`, () => {
    const step = workflow.step(job, STEP);
    expect(step.env).toEqual({ PLATFORM: '${{ inputs.platform }}' });
    expect(String(step.if)).toStartWith('(!cancelled())');
  });
}

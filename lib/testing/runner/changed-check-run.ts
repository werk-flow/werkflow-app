import { runSessionCommand, withTestSession } from '../local-stack/test-session';
import { staticGates } from '../selection/test-groups';
import type { ChangedCheckPlan } from './changed-check';
import { acquireHeavySlot } from './heavy-slot';
import { withWorkspaceTestLock } from './workspace-test-lock';

type Step = { name: string; command: readonly string[] };

/**
 * Above this many selected unit test files, the unit step runs `unit:all` through `test:verify`,
 * which sends it to Boat (verify-on-boat.ts). On netcup on 2026-12-20 the suite's 1,183 files took
 * 1,380 s alone and about twice as long beside the static gates, past the 1,200 s unit watchdog.
 * The lead's estimate from those runs, not an owner's value.
 */
const LOCAL_UNIT_FILES = 300;

/** Every Fast gate runs its registry script. Format and lint receive the changed files. */
export function changedCheckSteps(plan: ChangedCheckPlan, bun = process.execPath): Step[] {
  const steps: Step[] = [];
  for (const { id, script } of staticGates()) {
    const command = [bun, 'run', script];
    if (id === 'static:format') {
      if (!plan.formatted.length) continue;
      command.push(...plan.formatted.map((file) => `./${file}`));
    }
    if (id === 'static:lint') {
      if (!plan.linted.length) continue;
      command.push('--no-warn-ignored', ...plan.linted.map((file) => `./${file}`));
    }
    steps.push({ name: id, command });
  }
  steps.push({ name: 'shared stack', command: [bun, 'scripts/local-stack.ts', 'sync', '--no-wait'] });
  if (plan.unitTests.length > LOCAL_UNIT_FILES)
    steps.push({ name: 'unit:all', command: [bun, 'run', 'test:verify', '--group', 'unit:all'] });
  else if (plan.unitTests.length)
    steps.push({ name: 'unit', command: [bun, 'scripts/run-unit-tests.ts', ...plan.unitTests] });
  return steps;
}

async function runStep(step: Step, signal: AbortSignal, cwd: string) {
  const started = Date.now();
  let output = '';
  const append = (chunk: Buffer): void => {
    output += chunk.toString();
  };
  const code = await runSessionCommand(step.command, {
    cwd,
    signal,
    processGroup: 'contain-subcommands',
    onStdout: append,
    onStderr: append,
  }).catch((error: unknown) => {
    output += `\n${error instanceof Error ? error.message : String(error)}`;
    return 1;
  });
  return { name: step.name, code, output, seconds: (Date.now() - started) / 1000 };
}

/** Wait for every command, including after cancellation or a sibling's spawn error. */
export function runChangedCheck(steps: readonly Step[], repositoryRoot: string): Promise<number> {
  const started = Date.now();
  return withTestSession(async (signal) => {
    const slot = await acquireHeavySlot('check:changed', signal);
    try {
      const outcomes = await withWorkspaceTestLock(
        { operation: 'check:changed', repositoryRoot },
        async () => {
          const isUnit = ({ name }: Step): boolean => name.startsWith('unit');
          const run = (step: Step) => runStep(step, signal, repositoryRoot);
          const units = Promise.all(steps.filter(isUnit).map(run));
          const gates = await Promise.all(steps.filter((step) => !isUnit(step)).map(run));
          try {
            slot?.enterUnitPhase();
          } finally {
            await units;
          }
          return [...gates, ...(await units)];
        },
      );
      signal.throwIfAborted();
      let failed = false;
      for (const { name, code, output, seconds } of outcomes) {
        const passed = code === 0;
        failed ||= !passed;
        if (!passed) console.error(output.trim());
        console.info(`[check:changed] ${passed ? 'pass' : 'FAIL'} ${name} (${seconds.toFixed(1)} s)`);
      }
      console.info(
        `[check:changed] ${failed ? 'failed' : 'passed'} in ${((Date.now() - started) / 1000).toFixed(1)} s.`,
      );
      return failed ? 1 : 0;
    } finally {
      slot?.release();
    }
  });
}

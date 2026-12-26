import { runSessionCommand, withTestSession } from '../local-stack/test-session';
import { ADVISORY_GROUP_ID } from '../evidence/advisory-freshness';
import { staticGates } from '../selection/test-groups';
import type { ChangedCheckPlan } from './changed-check';
import { acquireHeavySlot, heavySlotSkip } from './heavy-slot';
import { withWorkspaceTestLock } from './workspace-test-lock';

type Step = { name: string; command: readonly string[] };

/**
 * Above this many selected unit test files, the unit step runs `unit:all` through `test:verify`,
 * which sends it to Boat (verify-on-boat.ts). On netcup on 2026-12-20 the suite's 1,183 files took
 * 1,380 s alone and about twice as long beside the static gates, past the 1,200 s unit watchdog.
 * The lead's estimate from those runs, not an owner's value.
 */
const LOCAL_UNIT_FILES = 300;

/**
 * Every Fast gate runs its registry script. Format and lint receive the changed files, and only a
 * change to the dependency inputs asks for new advisories, as in CI.
 */
export function changedCheckSteps(plan: ChangedCheckPlan, bun = process.execPath): Step[] {
  const steps: Step[] = [];
  for (const { id, script } of staticGates()) {
    if (id === ADVISORY_GROUP_ID && !plan.auditsDependencies) continue;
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

/**
 * The steps that take gigabytes: tsc 4.7 to 5.1, eslint 1.5, knip 0.5 and the unit tests 2 to 5. Every
 * other step takes little.
 */
const LARGE_STEPS = /^(?:static:(?:typecheck|lint|unused)|unit)/;

/**
 * Runs the large steps one after another beside the small ones, and resolves with the outcomes in step
 * order. On the PC on 2026-12-24 the large steps ran at once without measured room: with the agents they
 * passed the 9.6 GiB that T3 Code grants all agent work there, and a type check of 67 s took 43 minutes
 * (werk-flow/werkflow-app#1360).
 */
function runInTurns<Outcome>(
  steps: readonly Step[],
  run: (step: Step) => Promise<Outcome>,
): Promise<Outcome[]> {
  let turn: Promise<unknown> = Promise.resolve();
  return Promise.all(
    steps.map((step) => {
      if (!LARGE_STEPS.test(step.name)) return run(step);
      const outcome = turn.then(() => run(step));
      turn = outcome;
      return outcome;
    }),
  );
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
          const run = (step: Step) => runStep(step, signal, repositoryRoot);
          // Inside another command's slot nothing tells this run whether that command had measured room.
          // On the PC on 2026-12-25 it had none, and every step at once stalled the machine for 30 minutes
          // (werk-flow/werkflow-app#1550).
          const inTurns = slot ? !slot.measured : heavySlotSkip(process.env) === 'nested';
          if (inTurns) {
            slot?.enterUnitPhase();
            console.info(
              '[check:changed] No measured room for every step at once, so the large ones run one after another.',
            );
            return runInTurns(steps, run);
          }
          const isUnit = ({ name }: Step): boolean => name.startsWith('unit');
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

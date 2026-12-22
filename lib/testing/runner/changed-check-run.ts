import { UNIT_FALLBACK_EXIT } from '../boat/boat-unavailable';
import { changedSinceHead, localReason, uncommittedReason } from '../boat/verify-on-boat';
import { runSessionCommand, withTestSession } from '../local-stack/test-session';
import { staticGates } from '../selection/test-groups';
import type { ChangedCheckPlan } from './changed-check';
import { acquireHeavySlot } from './heavy-slot';
import { withWorkspaceTestLock } from './workspace-test-lock';

type Step = { name: string; command: readonly string[]; fallback?: Step };

// The CI lead's estimate from netcup's unit and static gate times, not an owner's value.
const PREFER_BOAT_ABOVE = 50;
// Larger selections risk exceeding the unit watchdog beside the static gates on netcup.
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
  const unit = { name: 'unit', command: [bun, 'scripts/run-unit-tests.ts', ...plan.unitTests] };
  if (plan.unitTests.length > PREFER_BOAT_ABOVE)
    steps.push({
      name: 'unit:all',
      command: [bun, 'run', 'test:verify', '--group', 'unit:all'],
      ...(plan.unitTests.length <= LOCAL_UNIT_FILES ? { fallback: unit } : {}),
    });
  else if (plan.unitTests.length) steps.push(unit);
  return steps;
}

async function runStep(step: Step, signal: AbortSignal, cwd: string) {
  const started = Date.now();
  let output = '';
  const append = (chunk: Buffer): void => {
    output += chunk.toString();
  };
  const verify = step.name === 'unit:all';
  const code = await runSessionCommand(step.command, {
    cwd,
    signal,
    processGroup: 'contain-subcommands',
    env: step.fallback ? { ...process.env, WERKFLOW_CHANGED_UNIT_FALLBACK: '1' } : process.env,
    gracefulTermination: verify,
    onStdout: verify ? (chunk) => process.stdout.write(chunk) : append,
    onStderr: append,
  }).catch((error: unknown) => {
    output += `\n${error instanceof Error ? error.message : String(error)}`;
    return 1;
  });
  return { name: step.name, code, output, seconds: (Date.now() - started) / 1000 };
}

async function runLocal(steps: readonly Step[], signal: AbortSignal, repositoryRoot: string) {
  const slot = await acquireHeavySlot('check:changed', signal);
  try {
    return await Promise.all(steps.map((step) => runStep(step, signal, repositoryRoot)));
  } finally {
    slot?.release();
    await slot?.released;
  }
}

async function runSteps(steps: readonly Step[], signal: AbortSignal, repositoryRoot: string) {
  const verify = steps.find((step) => step.name === 'unit:all');
  if (!verify) return runLocal(steps, signal, repositoryRoot);
  const local = steps.filter((step) => step !== verify);
  if (verify.fallback) {
    const reason =
      localReason(verify.command, process.env) ?? uncommittedReason(changedSinceHead(repositoryRoot));
    if (reason !== undefined) {
      console.info(
        `[check:changed] Running selected unit tests locally: ${reason || 'already on CI or Boat.'}`,
      );
      return runLocal([...local, verify.fallback], signal, repositoryRoot);
    }
  }

  // Spawn verify before acquireHeavySlot sets WERKFLOW_HEAVY_SLOT. If verify needs a local
  // plan it queues independently. Drain both even if acquiring the local slot fails.
  const [remote, gates] = await Promise.allSettled([
    runStep(verify, signal, repositoryRoot),
    runLocal(local, signal, repositoryRoot),
  ]);
  if (remote.status === 'rejected') throw remote.reason;
  if (gates.status === 'rejected') throw gates.reason;
  signal.throwIfAborted();
  if (verify.fallback && remote.value.code === UNIT_FALLBACK_EXIT)
    return [...gates.value, ...(await runLocal([verify.fallback], signal, repositoryRoot))];
  return [...gates.value, remote.value];
}

/** Wait for every command, including after cancellation or a sibling's spawn error. */
export function runChangedCheck(steps: readonly Step[], repositoryRoot: string): Promise<number> {
  const started = Date.now();
  return withTestSession(async (signal) => {
    const outcomes = await withWorkspaceTestLock({ operation: 'check:changed', repositoryRoot }, () =>
      runSteps(steps, signal, repositoryRoot),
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
  });
}

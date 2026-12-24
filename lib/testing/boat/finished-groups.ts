import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { z } from '../../zod';
import { groupResultSchema } from '../evidence/group-evidence';
import { blockedResults, PLANNED_GROUPS_FILE } from '../runner/verification-lifecycle';
import { type Machine, runScript, shellQuote } from './boat-machine';
import { permanent } from './boat-transfer';
import { resultFiles } from './result-files';

// A run that gives up on its machine first brings back the groups that finished there
// (docs/technical/boat-verification.md, "Fallback"). Their proofs pass the same import and the same
// reuse rules as a complete run's. The run itself stays unavailable, so the local plan records every
// other heavy group blocked.

const REPORTS = '.agent-logs/verification';
const RUNS = '.agent-logs/playwright-runs';
/** The archive of the finished groups, in the machine's home folder. */
const FINISHED_ARCHIVE = 'finished.tgz';
/** The run has already waited out its outage: packing waits no second one on a billed machine. */
const PACK_OUTAGE_MS = 60_000;

const reportSchema = z.looseObject({
  status: z.string(),
  completedAt: z.string().nullable(),
  results: z.array(groupResultSchema.loose()),
});
const plannedSchema = z.array(groupResultSchema.pick({ groupId: true, fingerprint: true, logPath: true }));

/**
 * Packs what the finished groups of a run that may still be going wrote since `before`, the evidence
 * folders it started with, into `<archive>.tgz`, and answers how many groups that are. One read of the
 * published report decides, and a copy of it, ended as failed, travels: a group that finishes
 * meanwhile, an unfinished browser run, a log still being written and a half-published file stay out.
 * The copy records every unfinished group blocked, as an interrupted run does, so a later plan
 * selects it again.
 */
export function packFinishedGroups(repository: string, before: readonly string[], archive: string): number {
  const known = new Set(before);
  const added = (parent: string) =>
    readdirSync(join(repository, parent), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${parent}/${entry.name}`)
      .filter((folder) => !known.has(folder));
  const [folder] = added(REPORTS);
  if (!folder) return 0;
  const reportFile = `${folder}/report.json`;
  const report = reportSchema.parse(JSON.parse(readFileSync(join(repository, reportFile), 'utf8')));
  const finished = report.results.length;
  if (!finished) return 0;
  const runs = new Set(report.results.map((result) => result.runKey));
  const logs = new Set(report.results.map((result) => basename(result.logPath)));
  const browserRuns = report.results.some((result) => result.runKey) ? added(RUNS) : [];
  const { files } = resultFiles(repository, [
    folder,
    ...browserRuns.filter((run) => runs.has(basename(run))),
  ]);
  const settled = files.filter(
    (file) =>
      file !== reportFile &&
      !file.endsWith('.tmp') &&
      (dirname(file) !== folder || !file.endsWith('.log') || logs.has(basename(file))),
  );

  if (report.status === 'running') {
    const completedAt = new Date().toISOString();
    const planned = plannedSchema.parse(
      JSON.parse(readFileSync(join(repository, folder, PLANNED_GROUPS_FILE), 'utf8')),
    );
    report.results.push(
      ...blockedResults(
        planned,
        report.results,
        completedAt,
        'The Boat run was given up before this group ended.',
      ),
    );
    Object.assign(report, { status: 'failed', completedAt });
  }

  const staging = mkdtempSync(`${archive}-`);
  mkdirSync(join(staging, folder), { recursive: true });
  writeFileSync(join(staging, reportFile), JSON.stringify(report));
  writeFileSync(join(staging, 'files.list'), settled.map((file) => `${file}\0`).join(''));
  execFileSync('tar', ['-cf', archive, reportFile], { cwd: staging });
  execFileSync('tar', ['-rf', archive, '--null', '-T', join(staging, 'files.list')], { cwd: repository });
  execFileSync('gzip', ['-f', '-S', '.tgz', archive]);
  // The run still holds the workspace lock, so nothing here can clean a failed group's world first.
  for (const { status, runKey } of report.results)
    if (status !== 'passed' && runKey)
      console.info(
        `[boat] the world of run ${runKey} ends with its machine. Run bun run test:runs cleanup ${runKey} on the workstation.`,
      );
  return finished;
}

/**
 * Runs `script` as `runScript` does. When the run gives up on it, the finished groups come back
 * through `importArchive` before the failure is thrown, unless the user interrupted the run or Boat
 * refused it for good: a rejected key or a machine that is gone.
 */
export async function runOrFetchFinished(
  machine: Machine & { repository: string },
  script: string,
  write: Parameters<typeof runScript>[2],
  signal: AbortSignal,
  importArchive: (name: string) => Promise<void>,
): ReturnType<typeof runScript> {
  try {
    return await runScript(machine, script, write, signal);
  } catch (error) {
    if (signal.aborted || permanent(error)) throw error;
    machine.log(`The run on ${machine.id} is given up (${String(error)}); fetching its finished groups.`);
    try {
      // The shell prints the last line, which ends the wait even while Boat reports the command running:
      // a checkout that never came holds no script to print it.
      const pack = `cd ${shellQuote(machine.repository)} && ~/.bun/bin/bun scripts/boat/finished-groups.ts ~/evidence-before.txt ~/finished; code=$?; printf '[boat] done, exit %s\\n' "$code"; exit "$code"`;
      const { exitCode } = await runScript({ ...machine, outageMs: PACK_OUTAGE_MS }, pack, write, signal);
      if (exitCode === 0) await importArchive(FINISHED_ARCHIVE);
      else machine.log('No finished group came back.');
    } catch (failure) {
      // -- The run's own failure is thrown below; without its results the run reads as before.
      machine.log(`No finished group came back: ${String(failure)}.`);
    }
    throw error;
  }
}

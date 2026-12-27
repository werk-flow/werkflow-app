import { resolve } from 'node:path';

import {
  confirmedStagingJob,
  configuredMcpServers,
  mcpConfigPaths,
  productionMcpRefusal,
  STAGING_DEPLOYMENTS_QUERY,
  STAGING_DISPATCHES,
  STAGING_SCRIPT_MARKS,
  stagingDeploymentJobs,
  stagingDeploymentLogged,
  stagingDispatchIds,
  stagingJobLogPath,
  stagingJobsPath,
  stagingScriptPath,
  stagingScriptsCurrent,
  supabaseProjectRefs,
} from '../../lib/security/production-access';

/**
 * PreToolUse hook for MCP calls, wired in .claude/settings.json and
 * .codex/hooks.json (pinned by lib/testing/runner/guard-wiring.test.ts): exits 2
 * with the reason when the tool reaches the production Supabase project or returns
 * production log text (lib/security/production-access.ts). A call it cannot read is
 * refused, and so is a Supabase call when the ref or the server configuration is
 * unreadable, and a build log call when GitHub's record of staging is.
 */
const repositoryRoot = resolve(import.meta.dir, '../..');

function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    // -- Undefined marks unreadable configuration; productionMcpRefusal rejects an unresolved Supabase target.
    return undefined;
  }
}

/**
 * Every GitHub read of one call ends within this many milliseconds, well inside
 * the hook's 20-second timeout. Claude Code blocks a call whose hook timed out
 * (`onFailure: "block"`), but Codex's hooks.json has no such setting, so the
 * guard must answer in time. WERKFLOW_STAGING_LOOKUP_MS may only shorten it.
 */
const LOOKUP_MS = Math.min(Number(process.env.WERKFLOW_STAGING_LOOKUP_MS) || 8_000, 8_000);

/** Whether a deployment is a staging build, read from GitHub with the machine's gh sign-in; undefined when unreadable. */
function isStagingBuild(id: string): boolean | undefined {
  const deadline = Date.now() + LOOKUP_MS;
  const gh = (...args: string[]): string | undefined => {
    const left = deadline - Date.now();
    if (left <= 0) return undefined;
    // SIGKILL: a child that ignores SIGTERM would hold the hook past its deadline.
    const answer = Bun.spawnSync({
      cmd: ['gh', ...args],
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: left,
      killSignal: 'SIGKILL',
    });
    return answer.exitCode === 0 ? answer.stdout.toString().trim() : undefined;
  };
  return attempt(() => {
    const runs = gh('api', STAGING_DISPATCHES);
    const ids = runs ? stagingDispatchIds(JSON.parse(runs)) : undefined;
    if (!ids) return undefined;
    if (!ids.length) return false;
    const variables = ids.flatMap((nodeId) => ['-f', `ids[]=${nodeId}`]);
    const answer = gh('api', 'graphql', '-f', `query=${STAGING_DEPLOYMENTS_QUERY}`, ...variables);
    const found = answer ? stagingDeploymentJobs(JSON.parse(answer), ids) : undefined;
    if (!found) return undefined;
    for (const job of found.get(id) ?? []) {
      const jobs = gh('api', stagingJobsPath(job.run));
      const sha = jobs ? confirmedStagingJob(JSON.parse(jobs), job) : undefined;
      if (sha === undefined) return undefined;
      if (sha === null) continue;
      const scripts = STAGING_SCRIPT_MARKS.map(({ path }) =>
        gh('api', '-H', 'Accept: application/vnd.github.raw', stagingScriptPath(path, sha)),
      );
      const current = stagingScriptsCurrent(scripts);
      if (current === undefined) return undefined;
      if (!current) continue;
      const log = gh('api', stagingJobLogPath(job.job), '--allow-escape-sequences');
      if (log === undefined) return undefined;
      if (stagingDeploymentLogged(log, id, sha)) return true;
    }
    return false;
  });
}

let call: unknown;
try {
  call = JSON.parse(await Bun.stdin.text());
} catch {
  console.error('Refused: the MCP guard could not read the tool call, so it cannot rule out PROD.');
  process.exit(2);
}
const reason =
  call && typeof call === 'object'
    ? productionMcpRefusal(
        { tool_name: Reflect.get(call, 'tool_name'), tool_input: Reflect.get(call, 'tool_input') },
        {
          productionRef: attempt(() => supabaseProjectRefs(repositoryRoot)?.production),
          servers: attempt(() =>
            configuredMcpServers(mcpConfigPaths(process.env.CLAUDE_PROJECT_DIR ?? repositoryRoot)),
          ),
          env: process.env,
          isStagingBuild,
        },
      )
    : 'Refused: the MCP guard could not read the tool call, so it cannot rule out PROD.';
if (reason) {
  console.error(reason);
  process.exit(2);
}
process.exit(0);

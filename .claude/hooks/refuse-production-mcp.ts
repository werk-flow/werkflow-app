import { resolve } from 'node:path';

import {
  configuredMcpServers,
  mcpConfigPaths,
  productionMcpRefusal,
  STAGING_DEPLOYMENTS_QUERY,
  STAGING_WORKFLOW,
  stagingDeploymentIds,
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

/** The staging workflow's deployments, read from GitHub with the machine's gh sign-in; undefined when unreadable. */
function stagingDeployments(): ReadonlySet<string> | undefined {
  const gh = (...args: string[]): string | undefined => {
    const answer = Bun.spawnSync({ cmd: ['gh', ...args], stdout: 'pipe', stderr: 'pipe', timeout: 20_000 });
    return answer.exitCode === 0 ? answer.stdout.toString().trim() : undefined;
  };
  return attempt(() => {
    const workflow = gh('api', STAGING_WORKFLOW, '--jq', '.node_id');
    const answer = workflow && gh('api', 'graphql', '-f', `query=${STAGING_DEPLOYMENTS_QUERY}`, '-f', `id=${workflow}`);
    return answer ? stagingDeploymentIds(JSON.parse(answer)) : undefined;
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
          stagingDeployments,
        },
      )
    : 'Refused: the MCP guard could not read the tool call, so it cannot rule out PROD.';
if (reason) {
  console.error(reason);
  process.exit(2);
}
process.exit(0);

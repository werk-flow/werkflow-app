import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readStagingAgentKeys } from '../../lib/security/staging-agent-key-file';
import { devMcpLaunch, mainWorktreeServer, supabaseProjectRefs } from '../../lib/security/supabase-dev-mcp';
import { startupEvidence, type StartupCategory } from '../../lib/security/supabase-dev-mcp-evidence';

/**
 * Claude Code and Codex use this machine's token for read-only access to staging.
 * Reserve stdout for MCP. Send refusals to stderr without values.
 */
const checkout = resolve(import.meta.dir, '../..');

function refuse(category: StartupCategory, why: string): never {
  record(category);
  console.error(`[supabase] Refused: ${why}`);
  process.exit(1);
}

// Keep all launcher imports local and dependency-free until setup installs the pinned server.
const markers = join(checkout, '.t3');
const done = join(markers, 'setup-done');
const failed = join(markers, 'setup-failed');
const pending = existsSync(join(markers, 'setup-running')) && !existsSync(done) && !existsSync(failed);
// Leave time for the handshake within both clients' 30-second startup limit.
const started = performance.now();
const deadline = started + 25_000;
const record = startupEvidence(markers, import.meta.path, started);
const fallback = pending ? mainWorktreeServer(checkout, deadline) : undefined;
if (pending) {
  while (!existsSync(failed)) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) refuse('setup-timeout', 'worktree setup timed out. Check .t3/setup-running.');
    if (fallback || existsSync(done)) break;
    await Bun.sleep(Math.min(100, remaining));
  }
  // Bun remembers a missing node_modules even before the first dynamic import.
  if (existsSync(done) && 'execve' in process && typeof process.execve === 'function') {
    record('restart');
    process.execve(
      process.execPath,
      [process.execPath, '--no-env-file', ...process.argv.slice(1)],
      process.env,
    );
  }
}
if (existsSync(failed)) refuse('setup-failure', 'worktree setup failed. Check .t3/setup-failed.');

function agentToken(): string | undefined {
  try {
    const keys = readStagingAgentKeys();
    return keys.file === 'present' ? keys.values.get('SUPABASE_DEV_ACCESS_TOKEN') : undefined;
  } catch {
    // -- Undefined triggers the missing-key refusal before starting the MCP server.
    return undefined;
  }
}

function projectRefs(): ReturnType<typeof supabaseProjectRefs> {
  try {
    return supabaseProjectRefs(checkout);
  } catch {
    // -- Undefined triggers the unresolved-project refusal before starting the MCP server.
    return undefined;
  }
}

function serverEntry(): string {
  try {
    // The package exports no path to its command, which sits beside its main module.
    return join(dirname(fileURLToPath(import.meta.resolve('@supabase/mcp-server-supabase'))), 'cli.js');
  } catch {
    return refuse(
      'missing-dependencies',
      `the pinned server is not installed. Run \`bun install --frozen-lockfile\` in ${checkout}.`,
    );
  }
}

const launch = devMcpLaunch({
  args: process.argv.slice(2),
  refs: projectRefs(),
  token: agentToken(),
  serverEntry: fallback ?? serverEntry(),
  env: process.env,
});
if ('refusal' in launch) refuse('access-refusal', launch.refusal);

let server: ReturnType<typeof Bun.spawn>;
try {
  server = Bun.spawn({
    cmd: [process.execPath, '--no-install', ...launch.args],
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
    env: launch.env,
  });
} catch {
  refuse('spawn-failure', 'the server could not start.');
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => server.kill(signal));
record('spawned');
const exitCode = await server.exited;
record('child-exit');
process.exit(exitCode);

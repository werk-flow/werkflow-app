import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Claude Code and Codex use this machine's token for read-only access to staging.
 * Reserve stdout for MCP. Send refusals to stderr without values.
 */
const checkout = resolve(import.meta.dir, '../..');

function refuse(why: string): never {
  console.error(`[supabase] Refused: ${why}`);
  process.exit(1);
}

// Bun can cache a failed resolution. Even the project checks import installed packages.
const markers = join(checkout, '.t3');
const done = join(markers, 'setup-done');
const failed = join(markers, 'setup-failed');
if (existsSync(join(markers, 'setup-running')) && !existsSync(done)) {
  // Leave time for the handshake within both clients' 30-second startup limit.
  const deadline = performance.now() + 25_000;
  while (!existsSync(done) && !existsSync(failed)) {
    if (performance.now() >= deadline) refuse('worktree setup timed out. Check .t3/setup-running.');
    await Bun.sleep(100);
  }
  // Bun remembers a missing node_modules even before the first dynamic import.
  if (existsSync(done) && 'execve' in process && typeof process.execve === 'function')
    process.execve(
      process.execPath,
      [process.execPath, '--no-env-file', ...process.argv.slice(1)],
      process.env,
    );
}
if (existsSync(failed)) refuse('worktree setup failed. Check .t3/setup-failed.');

const { supabaseProjectRefs } = await import('../../lib/security/production-access');
const { readStagingAgentKeys } = await import('../../lib/security/staging-agent-keys');
const { devMcpLaunch } = await import('../../lib/security/supabase-dev-mcp');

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
      `the pinned server is not installed. Run \`bun install --frozen-lockfile\` in ${checkout}.`,
    );
  }
}

const launch = devMcpLaunch({
  args: process.argv.slice(2),
  refs: projectRefs(),
  token: agentToken(),
  serverEntry: serverEntry(),
  env: process.env,
});
if ('refusal' in launch) refuse(launch.refusal);

let server: ReturnType<typeof Bun.spawn>;
try {
  server = Bun.spawn({
    cmd: [process.execPath, ...launch.args],
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
    env: launch.env,
  });
} catch {
  refuse('the server could not start.');
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => server.kill(signal));
process.exit(await server.exited);

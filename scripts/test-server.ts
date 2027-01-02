import { waitForLocalStackHealth } from '../lib/testing/local-stack/local-stack-startup';
import { randomBytes } from 'node:crypto';
import { createWriteStream, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { subscribeForDatabaseReadiness } from './realtime-probe';
import { runSessionCommand, withTestSession } from '../lib/testing/local-stack/test-session';
import { workspaceAppOrigin, workspacePorts } from '../lib/testing/runner/app-port';
import { gatewayClientToken } from '../lib/testing/gateway-clients';
import { TEST_SUPPORT_USER_IDS } from '../lib/testing/support-user';
import { testAiOrganizationId } from '../lib/testing/ai-test-organization';
import { withWorkspaceTestLock } from '../lib/testing/runner/workspace-test-lock';

const target = process.argv[2];
const prebuiltArgument = process.argv[3];
if (
  (target !== 'local' && target !== 'cloud') ||
  (prebuiltArgument !== undefined && prebuiltArgument !== '--prebuilt')
)
  throw new Error('Usage: bun run test:server <local|cloud> [--prebuilt]');
// --prebuilt serves a build recorded elsewhere, such as the CI Build job's, after proving it is this checkout's.
const prebuilt = prebuiltArgument === '--prebuilt';
const repositoryRoot = resolve(import.meta.dir, '..');

/**
 * The local Realtime service drops its tenant database connection after a few
 * idle minutes and rebuilds it on the next subscription; changes written in
 * the seconds after that cold start reach subscribers 7 to 13 seconds late
 * (incident of 2026-09-15). One subscription held for the server's lifetime
 * warms the tenant before the first group and keeps it warm between groups.
 */
async function keepRealtimeWarm(): Promise<() => Promise<void>> {
  const environment = new Map<string, string>();
  for (const line of (await readFile(resolve(repositoryRoot, '.env.local'), 'utf8')).split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match?.[1] && match[2] !== undefined) environment.set(match[1], match[2].replace(/^"(.*)"$/, '$1'));
  }
  const url = environment.get('NEXT_PUBLIC_SUPABASE_URL');
  const key = environment.get('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  const secret = environment.get('SUPABASE_SECRET_KEY');
  if (!url || !key || !secret)
    throw new Error(
      '.env.local must name NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY.',
    );
  // Channel authorization needs a user JWT (the sb_* keys are not accepted),
  // so the warm-up signs in a throwaway confirmed user without any
  // organization membership; RLS delivers it nothing, which is fine.
  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const email = `realtime-warm-up-${process.pid}-${Date.now()}@werkflow.local`;
  const password = crypto.randomUUID();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user)
    throw new Error(`Could not create the Realtime warm-up user: ${created.error?.message ?? 'no user'}`);
  const warmUpUserId = created.data.user.id;
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { timeout: 20_000 },
  });
  // The throwaway user is deleted on every exit, a failed warm-up included.
  const cleanUp = async (): Promise<void> => {
    client.realtime.disconnect();
    const deleted = await admin.auth.admin.deleteUser(warmUpUserId);
    if (deleted.error)
      console.warn(
        `[werkflow-test] Could not delete the Realtime warm-up user ${email}: ${deleted.error.message}`,
      );
  };
  let channel = client.channel('werkflow-test-realtime-warm-up');
  try {
    const signedIn = await client.auth.signInWithPassword({ email, password });
    if (signedIn.error || !signedIn.data.session)
      throw new Error(
        `Could not sign in the Realtime warm-up user: ${signedIn.error?.message ?? 'no session'}`,
      );
    await client.realtime.setAuth(signedIn.data.session.access_token);
    // A cold tenant rejects the first joins while it initializes (about ten
    // seconds) and does not confirm the database subscription of a rejected
    // join later, so each attempt uses a fresh channel until one is confirmed.
    const deadline = Date.now() + 120_000;
    for (let attempt = 1; ; attempt += 1) {
      const outcome = await subscribeForDatabaseReadiness(channel, 15_000);
      if (outcome === 'ok') break;
      await client.removeChannel(channel);
      if (Date.now() >= deadline)
        throw new Error(
          `The local Realtime tenant did not report database readiness within 120 s; last attempt: ${outcome}.`,
        );
      console.warn(
        `[werkflow-test] Realtime warm-up attempt ${attempt}: ${outcome}; retrying while the tenant initializes.`,
      );
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 5_000));
      channel = client.channel(`werkflow-test-realtime-warm-up-${attempt + 1}`);
    }
  } catch (error) {
    await client.removeChannel(channel);
    await cleanUp();
    throw error;
  }
  console.log('[werkflow-test] Realtime tenant is warm; holding the subscription for the server lifetime.');
  return async () => {
    await client.removeChannel(channel);
    await cleanUp();
  };
}

/**
 * The served build's output is the only record of a server-side failure
 * during a browser group; the P1-08 redirect of 2026-09-30 could not be traced
 * to its exception because that output lived in a terminal. Tee it to a capped
 * file per server lifetime, keeping the terminal stream unchanged.
 */
const SERVER_LOG_CAP_BYTES = 64 * 1024 * 1024;
function openServerLog(): {
  path: string;
  tee: (terminal: NodeJS.WriteStream) => (chunk: Buffer) => void;
  close: () => Promise<void>;
} {
  const directory = resolve(repositoryRoot, '.agent-logs/test-server');
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, `${new Date().toISOString().replace(/[-:.]/g, '')}-${target}.log`);
  const file = createWriteStream(path);
  let written = 0;
  return {
    path,
    tee: (terminal) => (chunk) => {
      terminal.write(chunk);
      if (written >= SERVER_LOG_CAP_BYTES) return;
      written += chunk.length;
      file.write(chunk);
      if (written >= SERVER_LOG_CAP_BYTES)
        file.write(
          `\n[werkflow-test] Server log capped at ${SERVER_LOG_CAP_BYTES} bytes; later output stays on the terminal only.\n`,
        );
    },
    close: () => new Promise((resolveClose) => file.end(resolveClose)),
  };
}

/**
 * The local gateway serves every checkout on the machine: the served build marks its requests with
 * this checkout's token, so a lab step counts its own (lib/testing/gateway-clients.ts).
 */
function gatewayClientEnvironment(): Record<string, string> {
  const token = gatewayClientToken(workspaceAppOrigin(repositoryRoot), 'server');
  const preload = resolve(repositoryRoot, 'lib/testing/runner/gateway-client-preload.mjs');
  return {
    // A file URL: NODE_OPTIONS splits on spaces, which a checkout path may hold.
    NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${pathToFileURL(preload).href}`]
      .filter(Boolean)
      .join(' '),
    WERKFLOW_GATEWAY_CLIENT_TOKEN: token,
    AWS_SDK_UA_APP_ID: token,
  };
}

await withTestSession(async (signal) => {
  // Bun loaded the old .env.local at startup. Children must read the newly
  // switched file instead of inheriting its previous backend keys.
  const childEnvironment: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(workspacePorts(repositoryRoot).app),
  };
  for (const key of Object.keys(childEnvironment)) {
    if (key !== 'SUPABASE_ACCESS_TOKEN' && /^(NEXT_PUBLIC_|SUPABASE_|R2_)/.test(key))
      delete childEnvironment[key];
  }
  // The local stack's support allowlist names the synthetic test users, so
  // the support journey and its captures run. A cloud target keeps the
  // allowlist of its own environment, or none.
  if (target === 'local') childEnvironment.SUPPORT_USER_IDS = TEST_SUPPORT_USER_IDS;
  else delete childEnvironment.SUPPORT_USER_IDS;
  // The local test server releases this checkout's KI organization, which the
  // KI journey seeds; it answers from recorded streams, since no key reaches it.
  if (target === 'local') childEnvironment.AI_ORGANIZATION_IDS = testAiOrganizationId(repositoryRoot);
  else delete childEnvironment.AI_ORGANIZATION_IDS;
  // Empty, not absent: Next and Bun never replace a variable the process already has, so a key in
  // an env file of this checkout cannot reach the build or the server (lib/ai/model-key-pin.test.ts).
  childEnvironment.WERKFLOW_KI_ANTHROPIC_KEY = '';
  // A real deployment can store wholesaler logins. This key lives as long as the server, and no login the
  // tests seed is sealed with it, so none ever opens.
  if (target === 'local') childEnvironment.WHOLESALER_ACCESS_KEY = `1:${randomBytes(32).toString('base64')}`;
  const run = async (
    command: readonly string[],
    output: { onStdout: (chunk: Buffer) => void; onStderr: (chunk: Buffer) => void } | undefined = undefined,
    serverEnvironment: Record<string, string> = {},
  ): Promise<void> => {
    const code = await runSessionCommand(command, {
      signal,
      cwd: repositoryRoot,
      env: {
        ...childEnvironment,
        ...serverEnvironment,
        WERKFLOW_TEST_LOCK_TOKEN: process.env.WERKFLOW_TEST_LOCK_TOKEN,
        WERKFLOW_TEST_LOCK_PATH: process.env.WERKFLOW_TEST_LOCK_PATH,
      },
      ...output,
    });
    if (code !== 0) throw new Error(`${command[1] ?? command[0]} exited ${code}.`);
  };
  await withWorkspaceTestLock({ operation: `prepare ${target} test server`, repositoryRoot }, async () => {
    if (target === 'local') await waitForLocalStackHealth(signal);
    await run([process.execPath, 'run', target === 'local' ? 'env:local' : 'env:staging']);
    if (target === 'local') await run(['docker', 'start', 'supabase_edge_runtime_werkflow-app']);
    await run([process.execPath, 'run', 'test:preflight', 'backend', target]);
    if (prebuilt) await run([process.execPath, 'run', 'test:preflight', 'build', target]);
    else {
      // The build takes a heavy slot itself (scripts/build.ts); serving takes none, so idle servers never block verification.
      await run([process.execPath, 'run', 'build']);
    }
  });
  const releaseRealtimeWarmUp = target === 'local' ? await keepRealtimeWarm() : null;
  const serverLog = openServerLog();
  console.log(
    `[werkflow-test] Serving the recorded ${target} build. Keep this process alive throughout verification. Server output is also written to ${serverLog.path}.`,
  );
  try {
    await run(
      [process.execPath, 'run', 'start'],
      { onStdout: serverLog.tee(process.stdout), onStderr: serverLog.tee(process.stderr) },
      target === 'local' ? gatewayClientEnvironment() : {},
    );
  } finally {
    await serverLog.close();
    await releaseRealtimeWarmUp?.();
  }
});

// check:changed scans docs/technical/environments.md
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { isJsonRecord } from '../supabase/json';

export const ENVIRONMENTS_DOC = 'docs/technical/environments.md';

/**
 * The production and staging Supabase project refs, read from the one place the
 * repository records them: the first row of the cloud-backend table in
 * docs/technical/environments.md. The production ref stays out of app code
 * (the prodRefSelectors lint rule), so code reads it from there.
 */
export function supabaseProjectRefs(repositoryRoot: string): { production: string; dev: string } | undefined {
  const doc = readFileSync(resolve(repositoryRoot, ENVIRONMENTS_DOC), 'utf8');
  const match = /^\| Supabase project \| `([a-z]{20})` \| `([a-z]{20})`/m.exec(doc);
  const [, production, dev] = match ?? [];
  return production && dev ? { production, dev } : undefined;
}

// `scripts/mcp/supabase-dev.ts` starts the pinned Supabase MCP server read-only on staging.
// The hook checks the configured ref. The wrapper refuses any other ref and passes the agent
// token only in the server's environment (docs/technical/machine-setup.md, step 4).

/** How the wrapper starts the server, or why it refuses to. */
export type DevMcpLaunch =
  | { refusal: string }
  | { args: readonly string[]; env: Readonly<Record<string, string | undefined>> };

/**
 * The only variables the server inherits: what it needs to run and reach the Management API
 * through a proxy or a private CA. Nothing else, so neither another credential nor a Bun setting
 * that logs request headers (`BUN_CONFIG_VERBOSE_FETCH`) reaches it.
 */
const INHERITED = [
  'PATH',
  'HOME',
  'TMPDIR',
  'LANG',
  'TZ',
  'HTTPS_PROXY',
  'https_proxy',
  'HTTP_PROXY',
  'http_proxy',
  'NO_PROXY',
  'no_proxy',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
] as const;

const USAGE = 'Start it as `bun scripts/mcp/supabase-dev.ts --project-ref=<staging ref>`';

/**
 * Require both documented refs, only staging's ref as an argument and the agent token.
 * Bun loads no `.env` file from the working directory, and the server gets only INHERITED and the
 * key file's token, never the agent's `SUPABASE_ACCESS_TOKEN`.
 */
export function devMcpLaunch(input: {
  args: readonly string[];
  refs: { production: string; dev: string } | undefined;
  token: string | undefined;
  serverEntry: string;
  env: Readonly<Record<string, string | undefined>>;
}): DevMcpLaunch {
  const { args, refs, token, serverEntry, env } = input;
  if (!refs) return { refusal: 'The project refs cannot be read from docs/technical/environments.md.' };
  const ref = args.length === 1 ? /^--project-ref=([a-z]{20})$/.exec(args[0] ?? '')?.[1] : undefined;
  if (ref === undefined) return { refusal: `${USAGE}, with nothing else.` };
  if (ref === refs.production)
    return { refusal: 'Production ref refused. The agent MCP server only reaches staging.' };
  if (ref !== refs.dev) return { refusal: `Expected the staging ref. ${USAGE}.` };
  if (!token)
    return {
      refusal:
        'SUPABASE_DEV_ACCESS_TOKEN is missing from the agent key file or out of its shape. Run `bun run agent-access:check`.',
    };
  const inherited: Record<string, string> = {};
  for (const name of INHERITED) {
    const value = env[name];
    if (value !== undefined) inherited[name] = value;
  }
  return {
    args: ['--no-env-file', serverEntry, `--project-ref=${refs.dev}`, '--read-only'],
    env: { ...inherited, SUPABASE_ACCESS_TOKEN: token },
  };
}

const SERVER = '@supabase/mcp-server-supabase';
const SERVER_FOLDER = join('node_modules', SERVER);
const SERVER_CLI = join(SERVER_FOLDER, 'dist/cli.js');

function mcpManifest(folder: string): Record<string, unknown> | undefined {
  const file = join(folder, 'package.json');
  if (realpathSync(file) !== file || !statSync(file).isFile()) return undefined;
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return isJsonRecord(parsed) ? parsed : undefined;
}

function serverPin(checkout: string): string | undefined {
  const dependencies = mcpManifest(checkout)?.devDependencies;
  const version = isJsonRecord(dependencies) ? dependencies[SERVER] : undefined;
  return typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version : undefined;
}

/** Only a linked checkout with a matching Git backlink can use the main worktree's installed CLI. */
export function mainWorktreeServer(checkout: string, deadline: number): string | undefined {
  // Once the local CLI appears, wait for setup to finish installing its dependencies.
  if (existsSync(join(checkout, SERVER_CLI))) return undefined;
  const timeout = Math.floor(deadline - performance.now());
  if (timeout <= 0) return undefined;
  try {
    const git = execFileSync(
      'git',
      ['rev-parse', '--path-format=absolute', '--absolute-git-dir', '--git-common-dir'],
      {
        cwd: checkout,
        env: { NODE_ENV: 'development', PATH: '/usr/bin:/bin' },
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout,
        killSignal: 'SIGKILL',
      },
    );
    const paths = new TextDecoder('utf-8', { fatal: true }).decode(git).split('\n');
    const [linked, common] = paths;
    if (
      !linked ||
      !common ||
      paths.length !== 3 ||
      paths[2] !== '' ||
      basename(common) !== '.git' ||
      dirname(linked) !== join(common, 'worktrees') ||
      realpathSync(linked) !== linked
    )
      return undefined;
    const backlink = readFileSync(join(linked, 'gitdir'), 'utf8').trimEnd();
    if (resolve(linked, backlink) !== join(checkout, '.git')) return undefined;

    const main = dirname(common);
    const pin = serverPin(checkout);
    if (!pin || serverPin(main) !== pin) return undefined;
    const installed = mcpManifest(join(main, SERVER_FOLDER));
    if (installed?.name !== SERVER || installed.version !== pin) return undefined;
    const cli = join(main, SERVER_CLI);
    return realpathSync(cli) === cli && statSync(cli).isFile() ? cli : undefined;
  } catch {
    // best-effort: an unverified CLI is unusable. The wrapper still requires local setup to succeed.
    return undefined;
  }
}

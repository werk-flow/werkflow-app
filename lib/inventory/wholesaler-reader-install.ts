import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import readerPin from './wholesaler-reader-pin.json';

// Places the private wholesaler-file reader where lib/inventory/wholesaler-reader.ts
// imports it: the git-ignored vendor/wholesaler-reader/src/. `bun install` runs it
// (scripts/fetch-wholesaler-reader.ts).
//
// With a key it fetches the commit in wholesaler-reader-pin.json with git and installs the
// reader's source from it. Git, not the REST API: the API's hourly limit is shared with every
// other use of the key's account, and a used-up limit failed builds
// (werk-flow/werkflow-planning#1232). Without a key it writes a stand-in that says no reader is
// installed; a Vercel production or preview build refuses that and fails instead of shipping
// without the reader. The key reaches git in its environment only: it is never in an argument,
// logged or written.
//
// To move the pin: merge in the reader's repository, put its commit in the pin file, run
// `bun scripts/fetch-wholesaler-reader.ts --github-login`, then `bun run typecheck`.
//
// Temporary (werk-flow/werkflow-planning#395): when this repository becomes private, the
// reader moves into it and this module, its script and the pin are deleted.

const VENDOR = join('vendor', 'wholesaler-reader');
const STAND_IN_PATH = 'src/index.ts';
const STAND_IN = `// Written by \`bun install\` (scripts/fetch-wholesaler-reader.ts) without the reader's key:
// no wholesaler-file reader is installed here (docs/technical/environments.md#credentials).
export const readDelivery = undefined;
`;
/** A `git ls-tree -z` line of a source file directly in the reader's src/: its mode, object and path. */
const SOURCE_ENTRY = /^(\d+) \w+ ([0-9a-f]+)\t(src\/[^/]+\.ts)$/;
/** The reader's tests stay behind. */
const TEST_FILE = /\.test\.ts$/;
/** A plain or an executable file. A symlink's content is its target's path, a submodule has none. */
const REGULAR_FILE = /^100(?:644|755)$/;
const FULL_SHA = /^[0-9a-f]{40}$/;

/** The signals that end the install from outside: Ctrl+C, a stopped build, a closed terminal. */
const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

/** Far above the seconds a fetch takes, far below a build's limit. */
const GIT_TIMEOUT_MS = 60_000;

/** A failure whose message names the cause and never carries the key or git's output; the only message the script prints. */
export class ReaderInstallError extends Error {}

/** Where the reader comes from. */
type ReaderSource = {
  /** The only address the key is sent to. */
  origin: string;
  pin: { repository: string; commit: string };
  timeoutMs: number;
};

const GITHUB: ReaderSource = { origin: 'https://github.com', pin: readerPin, timeoutMs: GIT_TIMEOUT_MS };

type InstallOptions = {
  root: string;
  env: Readonly<Record<string, string | undefined>>;
  /** The machine's GitHub login, passed only when the caller asked for it with an explicit flag. */
  githubLogin?: (() => string) | undefined;
  /** GitHub at the pinned commit, except in a test. */
  source?: ReaderSource;
};

export type ReaderInstall = { kind: 'reader'; repository: string; commit: string } | { kind: 'stand-in' };

export async function installWholesalerReader(options: InstallOptions): Promise<ReaderInstall> {
  const token = options.env.WERKFLOW_DATANORM_TOKEN?.trim() || machineLogin(options.githubLogin);
  if (!token) {
    if (isVercelDeployment(options.env))
      throw new ReaderInstallError(
        'WERKFLOW_DATANORM_TOKEN is not set. A Vercel production or preview build needs the wholesaler-file reader: set the variable in the Vercel project (docs/technical/environments.md#credentials).',
      );
    replaceVendor(options.root, { [STAND_IN_PATH]: STAND_IN });
    return { kind: 'stand-in' };
  }
  const source = options.source ?? GITHUB;
  replaceVendor(options.root, await fetchReader(token, source, options.env.PATH));
  return { kind: 'reader', ...source.pin };
}

function machineLogin(githubLogin: InstallOptions['githubLogin']): string | undefined {
  if (!githubLogin) return undefined;
  try {
    return githubLogin().trim();
  } catch {
    throw new ReaderInstallError('`gh auth token` failed: sign in with `gh auth login`.');
  }
}

function isVercelDeployment(env: InstallOptions['env']): boolean {
  return env.VERCEL === '1' && (env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview');
}

/** The reader's source files at the pinned commit, by path. Git checks the content against the commit's SHA. */
async function fetchReader(
  token: string,
  source: ReaderSource,
  path: string | undefined,
): Promise<Record<string, string>> {
  const { repository, commit } = source.pin;
  if (!FULL_SHA.test(commit))
    throw new ReaderInstallError('lib/inventory/wholesaler-reader-pin.json must name a full commit SHA.');
  const folder = mkdtempSync(join(tmpdir(), 'werkflow-wholesaler-reader-fetch-'));
  try {
    const environment = gitEnvironment(folder, path);
    const run = { folder, environment, source };
    await requireKeyConfiguration(run);
    await git(run, ['init', '--quiet', '--bare', '--template=', '--object-format=sha1']);
    await git({ ...run, environment: { ...environment, ...keyConfiguration(token, source) } }, [
      'fetch',
      '--quiet',
      // Maintenance would leave git's process group, with the key in its environment.
      '--no-auto-maintenance',
      '--no-tags',
      '--depth=1',
      `${source.origin}/${repository}`,
      commit,
    ]);
    const tree = await git(run, ['ls-tree', '-r', '-z', commit]);
    const files: Record<string, string> = {};
    for (const entry of tree.split('\0')) {
      const [, mode = '', object = '', file = ''] = SOURCE_ENTRY.exec(entry) ?? [];
      if (!file || TEST_FILE.test(file)) continue;
      if (!REGULAR_FILE.test(mode))
        throw new ReaderInstallError(`${file} in the pinned commit is not a regular file.`);
      files[file] = await git(run, ['cat-file', 'blob', object]);
    }
    if (!(STAND_IN_PATH in files)) throw new ReaderInstallError(`The pinned commit has no ${STAND_IN_PATH}.`);
    return files;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * Everything git sees of this machine: no configuration, credential helper, `.netrc`, prompt or
 * trace setting of its own, so only the given key counts. Messages stay English for `gitFailure`.
 */
function gitEnvironment(home: string, path: string | undefined): NodeJS.ProcessEnv {
  return {
    // The type asks for it; git ignores it.
    NODE_ENV: process.env.NODE_ENV,
    PATH: path,
    HOME: home,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
    LC_ALL: 'C',
  };
}

/** Git before 2.31 ignores `GIT_CONFIG_COUNT`: it would fetch without the key and blame the key. */
async function requireKeyConfiguration(run: GitRun): Promise<void> {
  const [, major, minor] = /^git version (\d+)\.(\d+)/.exec(await git(run, ['version'])) ?? [];
  if (Number(major) > 2 || (Number(major) === 2 && Number(minor) >= 31)) return;
  const found = major ? `${major}.${minor}` : 'of an unknown version';
  throw new ReaderInstallError(`git is ${found}. The reader's key needs git 2.31 or newer.`);
}

/** The key as a header for `origin` alone, in git's environment as .github/workflows/ci.yml passes it. */
function keyConfiguration(token: string, { origin, timeoutMs }: ReaderSource): Record<string, string> {
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  const entries = [
    [`http.${origin}/.extraheader`, `AUTHORIZATION: basic ${basic}`],
    // An empty value clears every helper, also one built into the machine's git.
    ['credential.helper', ''],
    ['http.followRedirects', 'false'],
    // An installer that was killed stops nothing, so a git that gets no data ends by itself.
    ['http.lowSpeedLimit', '1'],
    ['http.lowSpeedTime', String(Math.ceil((2 * timeoutMs) / 1000))],
  ];
  const configuration: Record<string, string> = { GIT_CONFIG_COUNT: String(entries.length) };
  for (const [index, [key = '', value = '']] of entries.entries()) {
    configuration[`GIT_CONFIG_KEY_${index}`] = key;
    configuration[`GIT_CONFIG_VALUE_${index}`] = value;
  }
  return configuration;
}

type GitRun = { folder: string; environment: NodeJS.ProcessEnv; source: ReaderSource };

/** Git's standard output. A failure names its cause and never quotes git, which repeats what GitHub sent. */
function git({ folder, environment, source }: GitRun, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    // A process group of its own: git's helper processes hold the key too, so a stop must reach them all.
    const child = spawn('git', args, {
      cwd: folder,
      env: environment,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    child.stdout.setEncoding('utf8').on('data', (text: string) => (stdout += text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => (stderr += text));

    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child.pid);
    }, source.timeoutMs);
    // Ctrl+C does not reach another process group, so the signal is passed on before it ends this process.
    const stop = (signal: NodeJS.Signals): void => {
      killGroup(child.pid);
      process.kill(process.pid, signal);
    };
    for (const signal of STOP_SIGNALS) process.once(signal, stop);
    const release = (): void => {
      clearTimeout(timer);
      for (const signal of STOP_SIGNALS) process.off(signal, stop);
    };

    child.once('error', (error) => {
      release();
      const missing = 'code' in error && error.code === 'ENOENT';
      reject(new ReaderInstallError(missing ? 'git is not installed.' : 'git could not be started.'));
    });
    // `close` comes once every process that holds git's output has ended.
    child.once('close', (code) => {
      release();
      if (timedOut)
        reject(new ReaderInstallError(`git ${args[0]} did not finish within ${source.timeoutMs / 1000} s.`));
      else if (code === 0) resolve(stdout);
      else reject(new ReaderInstallError(`git ${args[0]} failed: ${gitFailure(stderr, source.pin)}`));
    });
  });
}

/** Kills git and every process it started. */
function killGroup(groupId: number | undefined): void {
  if (groupId === undefined) return;
  try {
    process.kill(-groupId, 'SIGKILL');
  } catch {
    // best-effort: the group ended by itself (macOS answers EPERM while its last process is unreaped), and `close` follows.
  }
}

/** The cause git's message stands for, in this module's own words. */
function gitFailure(stderr: string, { repository, commit }: ReaderSource['pin']): string {
  // The first request fails with "unable to access" or "not found", a later one with "RPC failed".
  const status = /returned error: (\d{3})\b/.exec(stderr)?.[1];
  if (status === '429')
    return 'GitHub answered 429, too many requests. Neither the key nor the commit is the cause.';
  if (status === '403')
    return `GitHub answered 403: the key may not read ${repository}, or GitHub refuses requests for now.`;
  if (status === '404' || /repository .* not found/i.test(stderr))
    return `the key cannot read ${repository}, or the repository is not there.`;
  if (status) return `GitHub answered ${status}. Neither the key nor the commit is the cause.`;
  // With no prompt and no helper, git asks for a user name only after GitHub refused the key.
  if (/could not read Username|Authentication failed/.test(stderr))
    return 'GitHub refused the key: it is wrong, revoked or expired.';
  if (/not our ref/.test(stderr)) return `${repository} has no commit ${commit}.`;
  if (/unable to access|RPC failed/.test(stderr))
    return 'GitHub could not be reached, or the connection broke off.';
  return 'the cause is not one this script knows.';
}

/**
 * Replaces the vendor folder as a whole, so a failed write never leaves a mix of two installs. The
 * earlier install is moved aside and deleted last: a deletion that fails halfway leaves the new one whole.
 */
function replaceVendor(root: string, files: Record<string, string>): void {
  const target = join(root, VENDOR);
  const staging = `${target}.partial`;
  const previous = `${target}.previous`;
  for (const leftover of [staging, previous]) rmSync(leftover, { recursive: true, force: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(staging, path)), { recursive: true });
    writeFileSync(join(staging, path), text);
  }
  if (existsSync(target)) renameSync(target, previous);
  renameSync(staging, target);
  rmSync(previous, { recursive: true, force: true });
}

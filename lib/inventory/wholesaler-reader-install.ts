import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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
/** A source file directly in the reader's src/; its tests stay behind. */
const SOURCE_FILE = /^src\/[a-z0-9-]+\.ts$/;
const TEST_FILE = /\.test\.ts$/;
const FULL_SHA = /^[0-9a-f]{40}$/;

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
    await git(run, ['init', '--quiet', '--bare', '--template=']);
    await git({ ...run, environment: { ...environment, ...keyConfiguration(token, source.origin) } }, [
      'fetch',
      '--quiet',
      '--no-tags',
      '--depth=1',
      `${source.origin}/${repository}`,
      commit,
    ]);
    const tree = await git(run, ['ls-tree', '-r', '-z', '--name-only', commit]);
    const paths = tree.split('\0').filter((file) => SOURCE_FILE.test(file) && !TEST_FILE.test(file));
    if (!paths.includes(STAND_IN_PATH))
      throw new ReaderInstallError(`The pinned commit has no ${STAND_IN_PATH}.`);
    const files: Record<string, string> = {};
    for (const file of paths) files[file] = await git(run, ['cat-file', 'blob', `${commit}:${file}`]);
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

/** The key as a header for `origin` alone, in git's environment as .github/workflows/ci.yml passes it. */
function keyConfiguration(token: string, origin: string): Record<string, string> {
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  const entries = [
    [`http.${origin}/.extraheader`, `AUTHORIZATION: basic ${basic}`],
    // An empty value clears every helper, also one built into the machine's git.
    ['credential.helper', ''],
    ['http.followRedirects', 'false'],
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
    execFile(
      'git',
      args,
      {
        cwd: folder,
        env: environment,
        encoding: 'utf8',
        timeout: source.timeoutMs,
        killSignal: 'SIGKILL',
        maxBuffer: Infinity,
      },
      (error, stdout, stderr) => {
        if (!error) resolve(stdout);
        else if (error.code === 'ENOENT') reject(new ReaderInstallError('git is not installed.'));
        else if (error.killed)
          reject(
            new ReaderInstallError(`git ${args[0]} did not finish within ${source.timeoutMs / 1000} s.`),
          );
        else reject(new ReaderInstallError(`git ${args[0]} failed: ${gitFailure(stderr, source.pin)}`));
      },
    );
  });
}

/** The cause git's message stands for, in this module's own words. */
function gitFailure(stderr: string, { repository, commit }: ReaderSource['pin']): string {
  const status = /returned error: (\d{3})\b/.exec(stderr)?.[1];
  if (status === '429')
    return 'GitHub answered 429, too many requests. Neither the key nor the commit is the cause.';
  if (status === '403')
    return `GitHub answered 403: the key may not read ${repository}, or GitHub refuses requests for now.`;
  if (status) return `GitHub answered ${status}. Neither the key nor the commit is the cause.`;
  // With no prompt and no helper, git asks for a user name only after GitHub refused the key.
  if (/could not read Username|Authentication failed/.test(stderr))
    return 'GitHub refused the key: it is wrong, revoked or expired.';
  if (/repository .* not found/i.test(stderr))
    return `the key cannot read ${repository}, or the repository is not there.`;
  if (/not our ref/.test(stderr)) return `${repository} has no commit ${commit}.`;
  if (/unable to access/.test(stderr)) return 'GitHub could not be reached.';
  return 'the cause is not one this script knows.';
}

/** Replaces the vendor folder as a whole, so a failed write never leaves a mix of two installs. */
function replaceVendor(root: string, files: Record<string, string>): void {
  const target = join(root, VENDOR);
  const staging = `${target}.partial`;
  rmSync(staging, { recursive: true, force: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(staging, path)), { recursive: true });
    writeFileSync(join(staging, path), text);
  }
  rmSync(target, { recursive: true, force: true });
  renameSync(staging, target);
}

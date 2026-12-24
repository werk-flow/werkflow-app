// Rule test: `bun install` places the wholesaler-file reader only from its pinned commit, writes a stand-in without a key,
// fails a Vercel production or preview build without the reader, and never shows the key.
import { afterAll, beforeEach, expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gitEnvironment } from '../testing/boat/git-environment';
import { temporaryDirectory } from '../testing/temporary-directory';
import { installWholesalerReader } from './wholesaler-reader-install';

const KEY = 'github_pat_synthetic_key_0123456789';
const BASIC = Buffer.from(`x-access-token:${KEY}`).toString('base64');
const SOURCE = join('vendor', 'wholesaler-reader', 'src');
const REPOSITORY = 'synthetic/reader';
const PATH = process.env.PATH;

// A local GitHub: git's own HTTP server over a bare repository, and one repository per failure.
const served = temporaryDirectory('werkflow-reader-served-');
const bare = join(served, REPOSITORY);
const fixtureGit = (args: string[], input = ''): string =>
  execFileSync('git', args, {
    cwd: bare,
    input,
    encoding: 'utf8',
    env: {
      ...gitEnvironment(),
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@example.test',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@example.test',
    },
  }).trim();

/** Commits exactly these files on `main` and returns the commit. */
function commit(files: Record<string, string>): string {
  fixtureGit(['read-tree', '--empty']);
  for (const [path, text] of Object.entries(files)) {
    const blob = fixtureGit(['hash-object', '-w', '--stdin'], text);
    fixtureGit(['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`]);
  }
  const sha = fixtureGit(['commit-tree', fixtureGit(['write-tree']), '-m', 'synthetic']);
  // Every commit keeps a ref, as a merged commit does on GitHub.
  fixtureGit(['update-ref', `refs/heads/${sha}`, sha]);
  return sha;
}

mkdirSync(bare, { recursive: true });
fixtureGit(['init', '-q', '--bare']);
fixtureGit(['config', 'uploadpack.allowReachableSHA1InWant', 'true']);
const INDEX = "export { readDelivery } from './reader';\n";
const READER = 'export const readDelivery = () => "Lieferung für Köln";\n';
const PINNED = commit({
  'README.md': 'synthetic\n',
  'src/index.ts': INDEX,
  'src/nested/deep.ts': 'export {};\n',
  'src/reader.test.ts': 'export {};\n',
  'src/reader.ts': READER,
});
const LATER = commit({ 'src/index.ts': 'export const readDelivery = "later";\n' });
const WITHOUT_INDEX = commit({ 'src/reader.ts': READER });

type SeenRequest = { path: string; authorization: string | null };
let requests: SeenRequest[] = [];
beforeEach(() => {
  requests = [];
});

const HTTP_BACKEND = join(
  execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(),
  'git-http-backend',
);

/** One request through `git http-backend`, git's CGI server. */
async function serveGit(request: Request, url: URL): Promise<Response> {
  const run = Bun.spawn([HTTP_BACKEND], {
    env: {
      PATH,
      GIT_PROJECT_ROOT: served,
      GIT_HTTP_EXPORT_ALL: '1',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_PROTOCOL: request.headers.get('git-protocol') ?? '',
      HTTP_CONTENT_ENCODING: request.headers.get('content-encoding') ?? '',
      PATH_INFO: url.pathname,
      QUERY_STRING: url.search.slice(1),
      REQUEST_METHOD: request.method,
      CONTENT_TYPE: request.headers.get('content-type') ?? '',
    },
    stdin: new Uint8Array(await request.arrayBuffer()),
    stdout: 'pipe',
    stderr: 'ignore',
  });
  const answer = Buffer.from(await new Response(run.stdout).arrayBuffer());
  const end = answer.indexOf('\r\n\r\n');
  const headers = new Headers();
  for (const line of answer.subarray(0, end).toString().split('\r\n')) {
    const colon = line.indexOf(':');
    headers.append(line.slice(0, colon), line.slice(colon + 1).trim());
  }
  return new Response(answer.subarray(end + 4), { headers });
}

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  idleTimeout: 0,
  fetch(request) {
    const url = new URL(request.url);
    const authorization = request.headers.get('authorization');
    requests.push({ path: url.pathname, authorization });
    const [, owner, name] = url.pathname.split('/');
    if (owner === 'silent') return new Promise<Response>(() => {});
    if (owner === 'moved') return Response.redirect(`/${REPOSITORY}/info/refs${url.search}`, 302);
    // Git repeats a plain-text body in its error output, so each failure sends the key back.
    if (owner === 'status')
      return new Response(`refused ${KEY} ${authorization}`, {
        status: Number(name),
        headers: { 'content-type': 'text/plain', 'www-authenticate': 'Basic realm="GitHub"' },
      });
    return serveGit(request, url);
  },
});
afterAll(() => server.stop(true));

const github = (repository = REPOSITORY, sha = PINNED) => ({
  origin: `http://127.0.0.1:${server.port}`,
  pin: { repository, commit: sha },
  timeoutMs: 60_000,
});

/** Every way a fetch fails, with the cause its message must name. */
const FAILURES = [
  { source: github(REPOSITORY, '1'.repeat(40)), cause: `${REPOSITORY} has no commit ${'1'.repeat(40)}` },
  { source: github(REPOSITORY, 'main'), cause: 'must name a full commit SHA' },
  { source: github(REPOSITORY, WITHOUT_INDEX), cause: 'The pinned commit has no src/index.ts' },
  { source: github('status/401'), cause: 'GitHub refused the key' },
  { source: github('status/403'), cause: 'GitHub answered 403' },
  { source: github('status/404'), cause: 'the key cannot read status/404' },
  { source: github('status/429'), cause: 'too many requests. Neither the key nor the commit is the cause' },
  { source: github('status/503'), cause: 'GitHub answered 503' },
  { source: github('moved/reader'), cause: 'GitHub answered 302' },
  { source: github('status/200'), cause: 'the cause is not one this script knows' },
  { source: { ...github(), origin: 'http://127.0.0.1:1' }, cause: 'GitHub could not be reached' },
];

function checkout(): string {
  return temporaryDirectory('werkflow-wholesaler-reader-');
}

async function failure(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('The install did not fail.');
}

test('without a key every machine except a Vercel deployment gets the stand-in, and it reports no reader', async () => {
  for (const env of [
    {},
    { CI: 'true' },
    { VERCEL: '1', VERCEL_ENV: 'development' },
    { WERKFLOW_DATANORM_TOKEN: ' ' },
  ]) {
    const root = checkout();
    // A reader from an earlier install with a key does not survive an install without one.
    mkdirSync(join(root, SOURCE), { recursive: true });
    writeFileSync(join(root, SOURCE, 'reader.ts'), 'export {};\n');
    expect(await installWholesalerReader({ root, env, source: github() })).toEqual({ kind: 'stand-in' });
    expect(requests).toEqual([]);
    expect(readdirSync(join(root, SOURCE))).toEqual(['index.ts']);
    expect(await import(join(root, SOURCE, 'index.ts'))).toMatchObject({ readDelivery: undefined });
  }
});

test('a Vercel production or preview build without a key fails and installs nothing', async () => {
  for (const VERCEL_ENV of ['production', 'preview']) {
    const root = checkout();
    const message = await failure(
      installWholesalerReader({ root, env: { VERCEL: '1', VERCEL_ENV }, source: github() }),
    );
    expect(message).toContain('WERKFLOW_DATANORM_TOKEN is not set');
    expect(existsSync(join(root, 'vendor'))).toBe(false);
  }
});

test('the install script exits non-zero on a Vercel production build without a key', () => {
  // An empty variable is no key, as Vercel leaves it when the value was never set.
  const env = { ...process.env, VERCEL: '1', VERCEL_ENV: 'production', WERKFLOW_DATANORM_TOKEN: '' };
  const script = resolve(import.meta.dir, '../../scripts/fetch-wholesaler-reader.ts');
  const run = spawnSync('bun', [script], {
    env,
    encoding: 'utf8',
  });
  expect(run.status).toBe(1);
  expect(run.stderr).toContain('WERKFLOW_DATANORM_TOKEN is not set');
});

test("a key installs the reader's source files at the pinned commit, without its tests", async () => {
  const root = checkout();
  const install = await installWholesalerReader({
    root,
    env: { PATH, VERCEL: '1', VERCEL_ENV: 'production', WERKFLOW_DATANORM_TOKEN: KEY },
    source: github(),
  });
  expect(install).toEqual({ kind: 'reader', repository: REPOSITORY, commit: PINNED });
  expect(readdirSync(join(root, SOURCE)).sort()).toEqual(['index.ts', 'reader.ts']);
  expect(readFileSync(join(root, SOURCE, 'index.ts'), 'utf8')).toBe(INDEX);
  expect(readFileSync(join(root, SOURCE, 'reader.ts'), 'utf8')).toBe(READER);
  expect(existsSync(join(root, 'vendor', 'wholesaler-reader.partial'))).toBe(false);

  // Another pin replaces the folder as a whole: the file only the first commit has is gone.
  await installWholesalerReader({
    root,
    env: { PATH, WERKFLOW_DATANORM_TOKEN: KEY },
    source: github(REPOSITORY, LATER),
  });
  expect(readdirSync(join(root, SOURCE))).toEqual(['index.ts']);
});

test('a failed fetch names its cause without the key or what GitHub sent, and keeps the earlier install', async () => {
  await Promise.all(
    FAILURES.map(async ({ source, cause }) => {
      const root = checkout();
      await installWholesalerReader({ root, env: {}, source });
      const message = await failure(
        installWholesalerReader({ root, env: { PATH, WERKFLOW_DATANORM_TOKEN: KEY }, source }),
      );
      expect(message).toContain(cause);
      for (const secret of [KEY, BASIC, 'refused github_pat']) expect(message).not.toContain(secret);
      expect(readdirSync(join(root, SOURCE))).toEqual(['index.ts']);
      expect(await import(join(root, SOURCE, 'index.ts'))).toMatchObject({ readDelivery: undefined });
    }),
  );
  // The redirect was not followed, so the key went to no second address.
  expect(requests.filter((request) => request.path.startsWith('/moved/'))).toHaveLength(1);
});

test('a GitHub that never answers, or a machine without git, fails the install', async () => {
  const env = { PATH, WERKFLOW_DATANORM_TOKEN: KEY };
  const silent = { ...github('silent/reader'), timeoutMs: 1_000 };
  expect(await failure(installWholesalerReader({ root: checkout(), env, source: silent }))).toContain(
    'did not finish within 1 s',
  );
  const withoutGit = { ...env, PATH: temporaryDirectory('werkflow-reader-empty-path-') };
  expect(
    await failure(installWholesalerReader({ root: checkout(), env: withoutGit, source: github() })),
  ).toContain('git is not installed');
});

test("the key reaches git in its environment only, and the machine's own git settings play no part", async () => {
  const record = temporaryDirectory('werkflow-reader-git-record-');
  const machine = temporaryDirectory('werkflow-reader-machine-');
  const executable = (path: string, script: string): string => {
    writeFileSync(path, `#!/bin/sh\n${script}\n`);
    chmodSync(path, 0o755);
    return path;
  };
  // Records each git call's arguments and the folder it leaves behind.
  executable(
    join(machine, 'git'),
    `call="$(mktemp -d '${record}/call-XXXXXX')"
printf '%s\\n' "$@" > "$call/arguments"
PATH='${PATH}' git "$@"
status=$?
cp -R . "$call/folder"
exit $status`,
  );
  const asked = join(machine, 'asked');
  const helper = executable(join(machine, 'helper'), `touch '${asked}'; echo username=x; echo password=x`);
  writeFileSync(join(machine, '.gitconfig'), `[credential]\n\thelper = ${helper}\n`);
  writeFileSync(join(machine, '.netrc'), 'machine 127.0.0.1 login x password x\n');
  const env = {
    PATH: `${machine}:${PATH}`,
    HOME: machine,
    GIT_ASKPASS: helper,
    GIT_CONFIG_GLOBAL: join(machine, '.gitconfig'),
    WERKFLOW_DATANORM_TOKEN: KEY,
  };

  const root = checkout();
  await installWholesalerReader({ root, env, source: github() });
  await failure(installWholesalerReader({ root, env, source: github('status/401') }));

  expect(requests.length).toBeGreaterThan(2);
  for (const { authorization } of requests) expect(authorization).toBe(`basic ${BASIC}`);
  expect(existsSync(asked)).toBe(false);
  const calls = readdirSync(record);
  expect(calls.length).toBeGreaterThan(4);
  const files = [record, root].flatMap((folder) =>
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
  );
  expect(files.some((file) => file.endsWith('FETCH_HEAD'))).toBe(true);
  for (const file of files) {
    const content = readFileSync(file, 'latin1');
    for (const secret of [KEY, BASIC]) expect(content).not.toContain(secret);
  }
});

test("the machine's GitHub login is read only when asked for and no key variable is set", async () => {
  const root = checkout();
  let logins = 0;
  const githubLogin = () => {
    logins += 1;
    return `${KEY}\n`;
  };
  const variable = Buffer.from('x-access-token:variable-key').toString('base64');
  await installWholesalerReader({
    root,
    env: { PATH, WERKFLOW_DATANORM_TOKEN: 'variable-key' },
    githubLogin,
    source: github(),
  });
  expect(logins).toBe(0);
  expect(requests[0]?.authorization).toBe(`basic ${variable}`);
  requests = [];
  await installWholesalerReader({ root, env: { PATH }, githubLogin, source: github() });
  expect(logins).toBe(1);
  expect(requests[0]?.authorization).toBe(`basic ${BASIC}`);
});

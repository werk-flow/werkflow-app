// Rule test: `bun install` places the wholesaler-file reader only from its pinned commit, writes a stand-in without a key,
// fails a Vercel production or preview build without the reader, and never shows the key.
import { afterAll, beforeEach, expect, test } from 'bun:test';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gitEnvironment } from '../testing/boat/git-environment';
import { groupGone } from '../testing/local-stack/test-session';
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

const SYMLINK = '120000';
const SUBMODULE = '160000';

/** Commits exactly these files and returns the commit. `modes` names those that are not plain files. */
function commit(files: Record<string, string>, modes: Record<string, string> = {}): string {
  fixtureGit(['read-tree', '--empty']);
  for (const [path, text] of Object.entries(files)) {
    const mode = modes[path] ?? '100644';
    // A submodule's entry names a commit of another repository, which this one does not hold.
    const object = mode === SUBMODULE ? '2'.repeat(40) : fixtureGit(['hash-object', '-w', '--stdin'], text);
    fixtureGit(['update-index', '--add', '--cacheinfo', `${mode},${object},${path}`]);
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
const PINNED = commit(
  {
    'README.md': 'synthetic\n',
    'src/FooBar.ts': 'export {};\n',
    'src/executable.ts': 'export {};\n',
    'src/index.ts': INDEX,
    'src/nested/deep.ts': 'export {};\n',
    'src/reader.test.ts': 'export {};\n',
    'src/reader.ts': READER,
  },
  { 'src/executable.ts': '100755' },
);
const LATER = commit({ 'src/index.ts': 'export const readDelivery = "later";\n' });
const WITHOUT_INDEX = commit({ 'src/reader.ts': READER });
const LINKED_INDEX = commit(
  { 'src/index.ts': 'reader.ts', 'src/reader.ts': READER },
  { 'src/index.ts': SYMLINK },
);
const WITH_SUBMODULE = commit({ 'src/index.ts': INDEX, 'src/link.ts': '' }, { 'src/link.ts': SUBMODULE });

type SeenRequest = { path: string; authorization: string | null };
let requests: SeenRequest[] = [];
/** Resolves once a request arrived that is never answered. */
let unanswered = Promise.withResolvers<void>();
beforeEach(() => {
  requests = [];
  unanswered = Promise.withResolvers<void>();
});

const HTTP_BACKEND = join(
  execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(),
  'git-http-backend',
);

/** One request through `git http-backend`, git's CGI server. */
async function serveGit(request: Request, url: URL, path = url.pathname): Promise<Response> {
  const run = Bun.spawn([HTTP_BACKEND], {
    env: {
      PATH,
      GIT_PROJECT_ROOT: served,
      GIT_HTTP_EXPORT_ALL: '1',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_PROTOCOL: request.headers.get('git-protocol') ?? '',
      HTTP_CONTENT_ENCODING: request.headers.get('content-encoding') ?? '',
      PATH_INFO: path,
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

/** An answer whose connection ends in the middle of the body. */
function dropped(): Response {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('00'));
    },
    pull(controller) {
      controller.error();
    },
  });
  return new Response(body, { headers: { 'content-type': 'application/x-git-upload-pack-result' } });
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
    if (owner === 'silent') {
      unanswered.resolve();
      return new Promise<Response>(() => {});
    }
    if (owner === 'moved') return Response.redirect(`/${REPOSITORY}/info/refs${url.search}`, 302);
    // A `later` repository answers the discovery request and fails the one that follows it.
    if (owner === 'later' && request.method === 'GET')
      return serveGit(request, url, `/${REPOSITORY}/info/refs`);
    if (name === 'dropped') return dropped();
    // Git repeats a plain-text body in its error output, so each failure sends the key back.
    if (owner === 'status' || owner === 'later')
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
  {
    source: github(REPOSITORY, LINKED_INDEX),
    cause: 'src/index.ts in the pinned commit is not a regular file',
  },
  {
    source: github(REPOSITORY, WITH_SUBMODULE),
    cause: 'src/link.ts in the pinned commit is not a regular file',
  },
  { source: github('status/401'), cause: 'GitHub refused the key' },
  { source: github('status/403'), cause: 'GitHub answered 403' },
  { source: github('status/404'), cause: 'the key cannot read status/404' },
  { source: github('status/429'), cause: 'too many requests. Neither the key nor the commit is the cause' },
  { source: github('status/503'), cause: 'GitHub answered 503' },
  { source: github('later/401'), cause: 'GitHub refused the key' },
  { source: github('later/403'), cause: 'GitHub answered 403' },
  { source: github('later/404'), cause: 'the key cannot read later/404' },
  { source: github('later/429'), cause: 'too many requests. Neither the key nor the commit is the cause' },
  { source: github('later/503'), cause: 'GitHub answered 503' },
  { source: github('later/dropped'), cause: 'the connection broke off' },
  { source: github('moved/reader'), cause: 'GitHub answered 302' },
  { source: github('status/200'), cause: 'the cause is not one this script knows' },
  { source: { ...github(), origin: 'http://127.0.0.1:1' }, cause: 'GitHub could not be reached' },
];

function checkout(): string {
  return temporaryDirectory('werkflow-wholesaler-reader-');
}

function executable(path: string, script: string): string {
  writeFileSync(path, `#!/bin/sh\n${script}\n`);
  chmodSync(path, 0o755);
  return path;
}

/** A PATH whose git records the process group it runs in, and those groups. */
function groupRecorder(): { path: string; groups: () => number[] } {
  const folder = temporaryDirectory('werkflow-reader-groups-');
  const record = join(folder, 'groups');
  executable(join(folder, 'git'), `ps -o pgid= -p $$ >> '${record}'\nPATH='${PATH}'\nexec git "$@"`);
  const groups = (): number[] => readFileSync(record, 'utf8').trim().split(/\s+/).map(Number);
  return { path: `${folder}:${PATH}`, groups };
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
  expect(readdirSync(join(root, SOURCE)).sort()).toEqual([
    'FooBar.ts',
    'executable.ts',
    'index.ts',
    'reader.ts',
  ]);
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

test('an earlier install that cannot be deleted leaves the new one whole', async () => {
  const root = checkout();
  const locked = join(root, SOURCE, 'locked');
  mkdirSync(locked, { recursive: true });
  for (const folder of [join(root, SOURCE), locked]) writeFileSync(join(folder, 'old.ts'), 'export {};\n');
  chmodSync(locked, 0o555);
  try {
    // Only root may delete from the locked folder; for anyone else the install reports the failure.
    await Promise.allSettled([installWholesalerReader({ root, env: {}, source: github() })]);
    expect(readdirSync(join(root, SOURCE))).toEqual(['index.ts']);
  } finally {
    for (const parent of ['wholesaler-reader', 'wholesaler-reader.previous']) {
      const folder = join(root, 'vendor', parent, 'src', 'locked');
      if (existsSync(folder)) chmodSync(folder, 0o755);
    }
  }
});

test('a machine without git, or with one that would ignore the key, fails before a request', async () => {
  const folder = temporaryDirectory('werkflow-reader-old-git-');
  const install = (path: string) =>
    installWholesalerReader({
      root: checkout(),
      env: { PATH: path, WERKFLOW_DATANORM_TOKEN: KEY },
      source: github(),
    });
  expect(await failure(install(temporaryDirectory('werkflow-reader-empty-path-')))).toContain(
    'git is not installed',
  );
  const answer = (version: string): void => {
    // Git 3 plans SHA-256 as its default, which cannot fetch a SHA-1 commit.
    const script = `[ "$1" = version ] && echo '${version}' && exit
export GIT_DEFAULT_HASH=sha256
PATH='${PATH}'
exec git "$@"`;
    executable(join(folder, 'git'), script);
  };
  for (const [version, found] of [
    ['git version 1.99.0', 'git is 1.99.'],
    ['git version 2.30.9', 'git is 2.30.'],
    ['unexpected', 'git is of an unknown version.'],
  ] as const) {
    answer(version);
    const message = await failure(install(`${folder}:${PATH}`));
    expect(message).toBe(`${found} The reader's key needs git 2.31 or newer.`);
  }
  expect(requests).toEqual([]);
  for (const version of ['git version 2.31.0', 'git version 2.39.5 (Apple Git-154)', 'git version 3.0.0']) {
    answer(version);
    expect(await install(`${folder}:${PATH}`)).toMatchObject({ kind: 'reader' });
  }
});

test('a GitHub that never answers fails the install, and no process that holds the key is left', async () => {
  const { path, groups } = groupRecorder();
  const message = await failure(
    installWholesalerReader({
      root: checkout(),
      env: { PATH: path, WERKFLOW_DATANORM_TOKEN: KEY },
      source: { ...github('silent/reader'), timeoutMs: 2_000 },
    }),
  );
  expect(message).toBe('git fetch did not finish within 2 s.');
  // Git's network process was waiting for an answer when the time ran out.
  expect(requests).toHaveLength(1);
  // Without a group of its own, git would share this test's, which never ends.
  for (const group of groups()) expect(await groupGone(group, 1_000)).toBe(true);
});

/** Installs in a process of its own, whose real environment is this one's with `env` on top. */
function installProcess(
  options: { root: string; source: ReturnType<typeof github> },
  env: Record<string, string>,
) {
  const installer = JSON.stringify(join(import.meta.dir, 'wholesaler-reader-install.ts'));
  const script = `const { installWholesalerReader } = await import(${installer});
await installWholesalerReader({ ...${JSON.stringify(options)}, env: process.env });`;
  const run = spawn(process.execPath, ['-e', script], {
    env: { ...process.env, ...env, WERKFLOW_DATANORM_TOKEN: KEY },
    stdio: 'ignore',
  });
  const ended = Promise.withResolvers<number | NodeJS.Signals | null>();
  run.once('exit', (code, signal) => ended.resolve(signal ?? code));
  return { run, ended: ended.promise };
}

test('an install stopped from outside leaves no process that holds the key', async () => {
  for (const [signal, withinMs] of [
    ['SIGINT', 1_000],
    ['SIGTERM', 1_000],
    ['SIGHUP', 1_000],
    // Nothing can pass this one on: git ends by itself once it got no data for twice the time limit.
    ['SIGKILL', 20_000],
  ] as const) {
    unanswered = Promise.withResolvers<void>();
    const { path, groups } = groupRecorder();
    // The interrupted run's temporary folder goes with this one.
    const TMPDIR = temporaryDirectory('werkflow-reader-interrupted-');
    const source = { ...github('silent/reader'), timeoutMs: signal === 'SIGKILL' ? 3_000 : 60_000 };
    const { run, ended } = installProcess({ root: checkout(), source }, { PATH: path, TMPDIR });
    await unanswered.promise;
    run.kill(signal);
    expect(await ended).toBe(signal);
    for (const group of groups()) expect(await groupGone(group, withinMs)).toBe(true);
  }
});

test("the key reaches git in its environment only, and the machine's own git settings play no part", async () => {
  const record = temporaryDirectory('werkflow-reader-git-record-');
  const machine = temporaryDirectory('werkflow-reader-machine-');
  // Records each git call's arguments, the commands it starts and the folder it leaves behind.
  executable(
    join(machine, 'git'),
    `call="$(mktemp -d '${record}/call-XXXXXX')"
printf '%s\\n' "$@" > "$call/arguments"
GIT_TRACE2_EVENT="$call/trace" PATH='${PATH}' git "$@"
status=$?
cp -R . "$call/folder"
exit $status`,
  );
  const asked = join(machine, 'asked');
  const helper = executable(join(machine, 'helper'), `touch '${asked}'; echo username=x; echo password=x`);
  writeFileSync(join(machine, '.gitconfig'), `[credential]\n\thelper = ${helper}\n`);
  writeFileSync(join(machine, '.netrc'), 'machine 127.0.0.1 login x password x\n');
  const TMPDIR = temporaryDirectory('werkflow-reader-temporary-');
  const env = {
    PATH: `${machine}:${PATH}`,
    HOME: machine,
    TMPDIR,
    GIT_ASKPASS: helper,
    GIT_CONFIG_GLOBAL: join(machine, '.gitconfig'),
    GIT_TRACE_CURL: join(machine, 'curl-trace'),
    GIT_TRACE_REDACT: '0',
  };

  const root = checkout();
  expect(await installProcess({ root, source: github() }, env).ended).toBe(0);
  expect(await installProcess({ root, source: github('status/401') }, env).ended).toBe(1);
  // The folder git worked in is gone after a success and after a failure.
  expect(readdirSync(TMPDIR)).toEqual([]);

  expect(requests.length).toBeGreaterThan(2);
  for (const { authorization } of requests) expect(authorization).toBe(`basic ${BASIC}`);
  expect(existsSync(asked)).toBe(false);
  const calls = readdirSync(record);
  expect(calls.length).toBeGreaterThan(4);
  const files = [record, root, machine].flatMap((folder) =>
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
  );
  expect(files.some((file) => file.endsWith('FETCH_HEAD'))).toBe(true);
  for (const file of files) {
    const content = readFileSync(file, 'latin1');
    for (const secret of [KEY, BASIC]) expect(content).not.toContain(secret);
    // Git's own maintenance would outlive the fetch, outside the process group a stop reaches.
    if (file.endsWith('trace')) expect(content).not.toContain('"maintenance"');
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

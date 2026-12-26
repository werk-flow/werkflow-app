import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { resolve } from 'node:path';

import { expect } from '@playwright/test';
import { z } from 'zod';

import { machineReading, machineSpeed } from '../../../../lib/testing/boat/machine-speed';
import type { PoolSample } from '../../../../lib/testing/load/join-verdict';
import { requireEnv } from '../../../golden/support/env';
import { pace } from './pace';

// The throwaway Boat machine of the morning clock-in measurement (werk-flow/werkflow-planning#1225):
// its containers with the limits of Supabase's Micro size, and its app processes.

const ROOT = resolve(__dirname, '../../../..');

/** The load and the limits reach only a machine of this run alone, never a shared stack. */
export const onBoatMachine = (): boolean => process.env.WERKFLOW_BOAT_MACHINE === '1';

export function requireBoatMachine(): void {
  if (!onBoatMachine())
    throw new Error('The morning clock-in runs only on a Boat machine: it limits and loads the whole stack.');
}

async function run(command: string, args: readonly string[], input = ''): Promise<string> {
  requireBoatMachine();
  return new Promise((done, failed) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    let errors = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (errors += chunk.toString('utf8')));
    child.on('error', failed);
    child.on('close', (code) => {
      if (code === 0) done(output);
      else
        failed(new Error(`${command} ${args.slice(0, 3).join(' ')} exited ${code}: ${errors.slice(-2_000)}`));
    });
    child.stdin.end(input);
  });
}

const service = (name: string): string => `supabase_${name}_werkflow-app`;
export const DATABASE = service('db');
/** They share the database's two processors: a hosted project runs them on the same small instance. */
const BESIDE_THE_DATABASE = [service('rest'), service('auth')];
const ELSEWHERE = [service('kong'), service('realtime'), service('storage'), service('edge_runtime')];
const REALTIME = service('realtime');
const MEASURED_CONTAINERS = [DATABASE, ...BESIDE_THE_DATABASE, REALTIME, service('kong')];

/** The Supabase CLI whose Realtime these readings were checked against; another one may name things differently. */
const SUPABASE_CLI = '2.122.1';
const AUTH_POOL = ['GOTRUE_DB_MAX_POOL_SIZE', 'GOTRUE_DB_MAX_IDLE_POOL_SIZE'] as const;

/** Docker prints these two limits alone: the rest of Auth's environment holds secrets. */
async function authPool(): Promise<string> {
  const wanted = AUTH_POOL.map((name) => `(eq (index $part 0) "${name}")`).join(' ');
  const format = `{{range .Config.Env}}{{$part := split . "="}}{{if or ${wanted}}}{{println .}}{{end}}{{end}}`;
  const lines = (await run('docker', ['inspect', service('auth'), '--format', format])).trim().split('\n');
  return lines
    .filter((line) => AUTH_POOL.some((name) => line.startsWith(`${name}=`)))
    .toSorted()
    .join(', ');
}

export type StackVersions = { cli: string; postgres: string; images: string[]; authPool: string };

/** What runs here; throws when it is not the stack the measurement was cleared for. */
export async function stackVersions(): Promise<StackVersions> {
  const manifest: unknown = JSON.parse(
    readFileSync(resolve(ROOT, 'node_modules/supabase/package.json'), 'utf8'),
  );
  const cli =
    typeof manifest === 'object' && manifest !== null && 'version' in manifest
      ? String(manifest.version)
      : 'unknown';
  if (cli !== SUPABASE_CLI) throw new Error(`Supabase CLI ${cli} is installed, not ${SUPABASE_CLI}.`);
  const images = await run('docker', [
    ...['inspect', '--format', '{{.Config.Image}}'],
    ...[DATABASE, ...BESIDE_THE_DATABASE, ...ELSEWHERE],
  ]);
  const pool = await authPool();
  for (const name of AUTH_POOL)
    if (!pool.split(', ').includes(`${name}=10`))
      throw new Error(`Auth's pool is not the CLI's ten connections: ${pool || 'no limits set'}.`);
  return {
    cli,
    postgres: await psql('show server_version;'),
    images: images
      .trim()
      .split('\n')
      .map((image) => image.split('/').at(-1) ?? image),
    authPool: pool,
  };
}

type PsqlUser = 'postgres' | 'supabase_admin';
const psqlArguments = (user: PsqlUser): string[] => [
  ...['exec', '-i', DATABASE, 'psql', '-X', '-U', user, '-d', 'postgres'],
  ...['-v', 'ON_ERROR_STOP=1', '-A', '-t', '-q'],
];

export async function psql(sql: string, user: PsqlUser = 'postgres'): Promise<string> {
  return (await run('docker', psqlArguments(user), sql)).trim();
}

/** Micro's published values, and what stands in where Supabase publishes none. */
export const MICRO = {
  cpus: {
    value: '2',
    source: 'werk-flow/werkflow-planning#1225; the compute page says "shared" and names no count',
  },
  memory: { value: '1g', source: 'https://supabase.com/docs/guides/platform/compute-and-disk' },
  max_connections: { value: '60', source: 'https://supabase.com/docs/guides/platform/compute-and-disk' },
  shared_buffers: {
    value: '256MB',
    source:
      'not published; a quarter of the memory, https://www.postgresql.org/docs/17/runtime-config-resource.html',
  },
  work_mem: {
    value: '3500kB',
    source:
      'not published; a reading of a 60-connection project, https://github.com/hollisakins/campfire/issues/513',
  },
  effective_cache_size: {
    value: '768MB',
    source: 'not published; the same reading, https://github.com/hollisakins/campfire/issues/513',
  },
} as const;

const SETTINGS = ['max_connections', 'shared_buffers', 'work_mem', 'effective_cache_size'] as const;

/** A restarted database replays its log and its neighbours connect again before they answer. */
const RESTART_TIMEOUT_MS = 120_000;

async function until(what: string, ready: () => Promise<boolean>): Promise<void> {
  await expect(async () => expect(await ready(), `${what} is ready`).toBe(true)).toPass({
    // eslint-disable-next-line playwright-spec/bounded-timeout -- the wait's length is a result of the measurement, or a restart of the whole stack
    timeout: RESTART_TIMEOUT_MS,
    intervals: [500],
  });
}

const healthy = (container: string) => async (): Promise<boolean> =>
  (await run('docker', ['inspect', container, '--format', '{{.State.Health.Status}}'])).trim() === 'healthy';

async function settings(): Promise<Record<string, string>> {
  const shown = await psql(SETTINGS.map((name) => `show ${name};`).join('\n'), 'supabase_admin');
  return Object.fromEntries(
    shown.split('\n').map((value, index) => [SETTINGS[index] ?? `extra ${index}`, value]),
  );
}

/** Realtime reads every change of the seed from the log; it stays off until the database restarts. */
export async function stopRealtime(): Promise<void> {
  await run('docker', ['stop', service('realtime')]);
}

/** The processors of everything but the database and its neighbours; null on a machine too small to part. */
function otherProcessors(): string | null {
  const count = cpus().length;
  return count >= 6 ? `2-${count - 1}` : null;
}

export type Limits = {
  before: Record<string, string>;
  after: Record<string, string>;
  container: { cpus: number; memoryMb: number; swapMb: number; processors: string };
  otherProcessors: string | null;
  lockLogWorks: boolean;
  /** Read again after the restarts. */
  versions: StackVersions;
};

/** Gives the database Micro's size, restarts it, waits for the stack, and reads everything back. */
export async function limitDatabase(): Promise<Limits> {
  requireBoatMachine();
  const before = await settings();
  await psql(
    [
      ...SETTINGS.map((name) => `alter system set ${name} = '${MICRO[name].value}';`),
      // Postgres then logs every wait for a lock over 20 ms with its exact length.
      "alter system set log_lock_waits = 'on';",
      "alter system set deadlock_timeout = '20ms';",
      'create extension if not exists pg_stat_statements with schema extensions;',
      'checkpoint;',
    ].join('\n'),
    'supabase_admin',
  );
  await run('docker', ['stop', '-t', '60', DATABASE]);
  const { cpus: processors, memory } = MICRO;
  await run('docker', [
    ...['update', '--cpus', processors.value, '--memory', memory.value, '--memory-swap', memory.value],
    DATABASE,
  ]);
  const others = otherProcessors();
  if (others) {
    await run('docker', ['update', '--cpuset-cpus', '0,1', DATABASE, ...BESIDE_THE_DATABASE]);
    await run('docker', ['update', '--cpuset-cpus', others, ...ELSEWHERE]);
    // This process, its browser and the app processes it starts leave the database's processors alone.
    await run('taskset', ['-a', '-c', '-p', others, String(process.pid)]);
  }
  await run('docker', ['start', DATABASE]);
  await until('The database', healthy(DATABASE));
  await run('docker', ['restart', ...BESIDE_THE_DATABASE]);
  await run('docker', ['start', service('realtime')]);
  await until('Realtime', healthy(service('realtime')));
  // The gateway remembers addresses, and a restarted container may have a new one.
  await run('docker', ['restart', service('kong')]);
  await until('The gateway', healthy(service('kong')));
  await until('Auth', healthy(service('auth')));
  const gateway = requireEnv('NEXT_PUBLIC_SUPABASE_URL');
  const apikey = requireEnv('SUPABASE_SECRET_KEY');
  await until('The Data API', async () => {
    const answer = await fetch(`${gateway}/rest/v1/organizations?select=id&limit=1`, { headers: { apikey } });
    return answer.ok;
  });

  const [nano, bytes, swap, set] = (
    await run('docker', [
      ...['inspect', DATABASE, '--format'],
      '{{.HostConfig.NanoCpus}} {{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.HostConfig.CpusetCpus}}',
    ])
  )
    .trim()
    .split(' ');
  const container = {
    cpus: Number(nano) / 1e9,
    memoryMb: Number(bytes) / 1_048_576,
    swapMb: Number(swap) / 1_048_576,
    processors: set || 'all',
  };
  if (container.cpus !== 2 || container.memoryMb !== 1024 || container.swapMb !== 1024)
    throw new Error(`The database's limits did not take: ${JSON.stringify(container)}.`);
  const now = await settings();
  for (const name of SETTINGS)
    if (now[name] !== MICRO[name].value)
      throw new Error(`${name} reads ${now[name]}, not ${MICRO[name].value}.`);
  return {
    before,
    after: now,
    container,
    otherProcessors: others,
    lockLogWorks: await lockLogWorks(),
    versions: await stackVersions(),
  };
}

/** Makes one wait on purpose: a log without it would read as "nobody waited". */
async function lockLogWorks(): Promise<boolean> {
  const since = new Date(Date.now() - 1_000).toISOString();
  const holder = psql('begin; select pg_advisory_xact_lock(1225); select pg_sleep(1); commit;');
  await pace(400);
  await psql('begin; select pg_advisory_xact_lock(1225); commit;');
  await holder;
  return /acquired \w+ on advisory lock .* after [\d.]+ ms/.test(await databaseLog(since));
}

/** A container's log with its standard error, where Postgres writes. */
const logOf = (container: string, since: string): Promise<string> =>
  run('sh', ['-c', 'exec docker logs --since "$1" "$2" 2>&1', 'log', since, container]);

export const databaseLog = (since: string): Promise<string> => logOf(DATABASE, since);
export const realtimeLog = async (since: string): Promise<string[]> =>
  (await logOf(REALTIME, since)).split('\n');

/** Realtime keeps a tenant's settings this long before it reads them again. */
const TENANT_CACHE_MS = 31_000;

/**
 * Sets how many connections Realtime uses for new subscriptions. The restart forgets earlier timeouts
 * and writes the local tenant anew, so the size is set after it and before the first join.
 */
export async function setRealtimePool(size: number): Promise<string> {
  await run('docker', ['restart', REALTIME]);
  await until('Realtime', healthy(REALTIME));
  const stored = await psql(
    `update _realtime.extensions set settings = settings || jsonb_build_object('subcriber_pool_size', ${size})
      where type = 'postgres_cdc_rls' returning settings->>'subcriber_pool_size';`,
    'supabase_admin',
  );
  await run('docker', ['restart', service('kong')]);
  await until('The gateway', healthy(service('kong')));
  await pace(TENANT_CACHE_MS);
  return stored;
}

/**
 * Changes the company's settings, which every member may read: a clock-in reaches only the person and
 * the office. Returns the row's new time in milliseconds.
 */
export async function changeSettings(organizationId: string): Promise<number> {
  const mark = Number(
    await psql(
      `insert into public.organization_settings (organization_id, updated_at) values ('${organizationId}', clock_timestamp())
        on conflict (organization_id) do update set updated_at = excluded.updated_at
        returning extract(epoch from updated_at) * 1000;`,
    ),
  );
  if (!mark) throw new Error('The settings did not change.');
  return mark;
}

/** No page is in Realtime's list, and nothing is being written into it. */
export async function realtimeIsQuiet(): Promise<boolean> {
  const left = await psql(
    `select (select count(*) from realtime.subscription) + (select count(*) from pg_stat_activity
      where application_name = 'realtime_subscription_manager_pub' and state <> 'idle');`,
    'supabase_admin',
  );
  return left === '0';
}

const joinStatementsSchema = z.object({
  calls: z.number(),
  meanMs: z.number().nullable(),
  maxMs: z.number().nullable(),
  totalMs: z.number().nullable(),
});

/** The finished statements that write a page's tables into Realtime's list, since the last reset. */
export async function joinStatements(): Promise<z.infer<typeof joinStatementsSchema>> {
  const answer: unknown = JSON.parse(
    await psql(
      `select json_build_object('calls', coalesce(sum(calls), 0),
        'meanMs', round((sum(total_exec_time) / nullif(sum(calls), 0))::numeric, 2),
        'maxMs', round(max(max_exec_time)::numeric, 1), 'totalMs', round(sum(total_exec_time)::numeric))
      from extensions.pg_stat_statements where query like '%insert into realtime.subscription%';`,
      'supabase_admin',
    ),
  );
  return joinStatementsSchema.parse(answer);
}

export async function gatewayLog(since: string, until: string): Promise<string[]> {
  const command = 'exec docker logs --since "$1" --until "$2" "$3" 2>&1';
  return (await run('sh', ['-c', command, 'log', since, until, service('kong')])).split('\n');
}

/**
 * Lifts the limits and brings the database and Realtime back up, wherever a failure left them, so the
 * history is removed and the world cleaned at full speed.
 */
export async function restoreStack(): Promise<void> {
  const count = cpus().length;
  await run('docker', [
    ...['update', '--cpus', String(count), '--cpuset-cpus', `0-${count - 1}`],
    ...['--memory', '6g', '--memory-swap', '6g', DATABASE],
  ]);
  await run('docker', ['start', DATABASE, service('realtime')]);
  await until('The database', healthy(DATABASE));
}

/** Where the kernel counts what each container of the stack uses. */
async function controlGroups(): Promise<Map<string, string>> {
  const groups = new Map<string, string>();
  for (const container of MEASURED_CONTAINERS) {
    const answer = await run('docker', ['inspect', container, '--format', '{{.Id}} {{.State.Pid}}']);
    const [id = '', pid = ''] = answer.trim().split(' ');
    const own = /^0::(.+)$/m.exec(readFileSync(`/proc/${pid}/cgroup`, 'utf8'))?.[1] ?? '';
    const path = [own, `/system.slice/docker-${id}.scope`, `/docker/${id}`]
      .map((candidate) => `/sys/fs/cgroup${candidate}`)
      .find((candidate) => existsSync(`${candidate}/cpu.stat`));
    if (!path) throw new Error(`No counters for ${container}.`);
    groups.set(container, path);
  }
  return groups;
}

const counter = (text: string, name: string): number =>
  Number(new RegExp(`^${name} (\\d+)$`, 'm').exec(text)?.[1] ?? 0);
const readOr = (path: string, fallback: string): string =>
  existsSync(path) ? readFileSync(path, 'utf8') : fallback;

function containerCounters(path: string) {
  const cpu = readFileSync(`${path}/cpu.stat`, 'utf8');
  const io = readOr(`${path}/io.stat`, '');
  const sum = (name: string): number =>
    [...io.matchAll(new RegExp(`\\b${name}=(\\d+)`, 'g'))].reduce(
      (total, match) => total + Number(match[1]),
      0,
    );
  return {
    usedMs: counter(cpu, 'usage_usec') / 1_000,
    throttledMs: counter(cpu, 'throttled_usec') / 1_000,
    memoryMb: Number(readOr(`${path}/memory.current`, '0')) / 1_048_576,
    outOfMemory: counter(readOr(`${path}/memory.events`, ''), 'oom_kill'),
    reads: sum('rios'),
    writes: sum('wios'),
  };
}

/** The processor time of a process so far, in milliseconds; Linux counts it in hundredths of a second. */
function processMs(pid: number): number {
  const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1)?.split(' ') ?? [];
  return (Number(fields[11]) + Number(fields[12])) * 10;
}

export type AppProcesses = { origins: string[]; pids: number[]; stop: () => void };

/**
 * Several processes of the served build. One process sends at most eight requests to Supabase at
 * once (lib/supabase/fetch-with-timeout.ts); a hosted app runs as many processes as it needs, so
 * one process alone would hide what 35 people do to the database.
 */
export async function startApp(count: number): Promise<AppProcesses> {
  requireBoatMachine();
  const children: ChildProcess[] = [];
  const stop = (): void => {
    for (const child of children) child.kill();
  };
  process.once('exit', stop);
  const ports = Array.from({ length: count }, (_, index) => 31_225 + index);
  for (const port of ports)
    children.push(
      spawn('node', [resolve(ROOT, 'node_modules/next/dist/bin/next'), 'start', '-p', String(port)], {
        cwd: ROOT,
        env: { ...process.env, NODE_ENV: 'production', WERKFLOW_KI_ANTHROPIC_KEY: '' },
        stdio: 'ignore',
      }),
    );
  const origins = ports.map((port) => `http://localhost:${port}`);
  for (const origin of origins)
    await until(`The app at ${origin}`, async () => (await fetch(`${origin}/login`)).ok);
  return { origins, pids: children.flatMap((child) => (child.pid ? [child.pid] : [])), stop };
}

const SAMPLE = `select json_build_object(
  'connections', count(*) filter (where backend_type = 'client backend'),
  'active', count(*) filter (where backend_type = 'client backend' and state = 'active'),
  'waiting', count(*) filter (where wait_event_type = 'Lock'),
  'longestWaitMs', (select coalesce(max(extract(epoch from clock_timestamp() - waitstart) * 1000), 0)::int from pg_locks where not granted),
  'dataApi', count(*) filter (where usename = 'authenticator'),
  'auth', count(*) filter (where usename = 'supabase_auth_admin'),
  'live', count(*) filter (where application_name ilike 'realtime%'),
  'livePoolJoinMs', (coalesce(max(extract(epoch from clock_timestamp() - xact_start)) filter (where application_name = 'realtime_subscription_manager_pub' and state <> 'idle'), 0) * 1000)::int,
  'livePool', count(*) filter (where application_name = 'realtime_subscription_manager_pub'),
  'livePoolBusy', count(*) filter (where application_name = 'realtime_subscription_manager_pub' and state <> 'idle'))
from pg_stat_activity where pid <> pg_backend_pid();
`.replaceAll('\n', ' ');

type Sample = {
  connections: number;
  active: number;
  waiting: number;
  longestWaitMs: number;
  dataApi: number;
  auth: number;
  live: number;
  /** The age of the oldest join that holds a connection. */
  livePoolJoinMs: number;
  livePool: number;
  livePoolBusy: number;
};

function isSample(value: unknown): value is Sample {
  return typeof value === 'object' && value !== null && 'connections' in value && 'longestWaitMs' in value;
}

/** Follows the machine and the database during one pattern. */
export async function watchMachine(appPids: readonly number[]) {
  const groups = await controlGroups();
  const probe = spawn('docker', psqlArguments('supabase_admin'), { stdio: ['pipe', 'pipe', 'ignore'] });
  const samples: Sample[] = [];
  const pool: PoolSample[] = [];
  let buffer = '';
  let asked = 0;
  let answered = 0;
  probe.stdout.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('{')) continue;
      answered += 1;
      const sample: unknown = JSON.parse(line);
      if (!isSample(sample)) continue;
      samples.push(sample);
      pool.push({ at: Date.now(), connections: sample.livePool, busy: sample.livePoolBusy });
    }
  });
  await psql('select extensions.pg_stat_statements_reset();', 'supabase_admin');
  const blocks = async (): Promise<number[]> =>
    (
      await psql(
        "select blks_read, blks_hit from pg_stat_database where datname = 'postgres';",
        'supabase_admin',
      )
    )
      .split('|')
      .map(Number);
  const reading = () =>
    machineReading(readFileSync('/proc/cpuinfo', 'utf8'), readFileSync('/proc/stat', 'utf8'), 0);
  const counters = () => new Map([...groups].map(([name, path]) => [name, containerCounters(path)]));
  const loads: number[] = [];
  /** The database's use of each half second, in processors. */
  const databaseUse: number[] = [];
  const databaseGroup = groups.get(DATABASE) ?? '';
  const blocksBefore = await blocks();
  const since = new Date().toISOString();
  const startedAt = Date.now();
  const before = {
    reading: reading(),
    counters: counters(),
    app: appPids.map(processMs),
    own: process.cpuUsage(),
  };
  let last = { at: startedAt, usedMs: containerCounters(databaseGroup).usedMs };
  const asking = setInterval(() => {
    // One question at a time: a database that answers late is asked less often.
    if (asked > answered) return;
    asked += 1;
    probe.stdin.write(`${SAMPLE}\n`);
  }, 100);
  const reading500 = setInterval(() => {
    const at = Date.now();
    const { usedMs } = containerCounters(databaseGroup);
    databaseUse.push((usedMs - last.usedMs) / (at - last.at));
    last = { at, usedMs };
    loads.push(loadavg()[0] ?? 0);
  }, 500);

  return async () => {
    clearInterval(asking);
    clearInterval(reading500);
    const wallMs = Date.now() - startedAt;
    const afterwards = {
      reading: reading(),
      counters: counters(),
      app: appPids.map(processMs),
      own: process.cpuUsage(before.own),
    };
    probe.stdin.end();
    const [read = 0, hit = 0] = await blocks();
    const statements = await psql(
      `select coalesce(json_agg(top), '[]') from (
        select left(regexp_replace(query, '\\s+', ' ', 'g'), 220) statement, calls::int, round(mean_exec_time::numeric, 1) mean_ms,
          round(max_exec_time::numeric, 1) max_ms, round(total_exec_time::numeric) total_ms, shared_blks_read::int blocks_read
        from extensions.pg_stat_statements where query not ilike '%pg_stat_%'
          and (queryid in (select queryid from extensions.pg_stat_statements where query not ilike '%pg_stat_%' order by max_exec_time desc limit 8)
            or queryid in (select queryid from extensions.pg_stat_statements where query not ilike '%pg_stat_%' order by total_exec_time desc limit 8))
        order by max_exec_time desc) top;`,
      'supabase_admin',
    );
    const slowest: unknown = JSON.parse(statements);
    const round = (value: number): number => Math.round(value * 100) / 100;
    const speed = machineSpeed(before.reading, afterwards.reading, loads);
    return {
      since,
      wallMs,
      machine: speed,
      containers: Object.fromEntries(
        MEASURED_CONTAINERS.map((name) => {
          const from = before.counters.get(name);
          const to = afterwards.counters.get(name);
          if (!from || !to) throw new Error(`No counters for ${name}.`);
          return [
            name,
            {
              processors: round((to.usedMs - from.usedMs) / wallMs),
              throttledMs: Math.round(to.throttledMs - from.throttledMs),
              memoryMb: Math.round(to.memoryMb),
              outOfMemory: to.outOfMemory - from.outOfMemory,
              diskReads: to.reads - from.reads,
              diskWrites: to.writes - from.writes,
            },
          ];
        }),
      ),
      databasePeakProcessors: round(Math.max(0, ...databaseUse)),
      appProcessors: afterwards.app.map((ms, index) => round((ms - (before.app[index] ?? 0)) / wallMs)),
      generatorProcessors: round((afterwards.own.user + afterwards.own.system) / 1_000 / wallMs),
      database: {
        samples: samples.length,
        connections: Math.max(0, ...samples.map((sample) => sample.connections)),
        dataApiConnections: Math.max(0, ...samples.map((sample) => sample.dataApi)),
        authConnections: Math.max(0, ...samples.map((sample) => sample.auth)),
        livePoolConnections: Math.max(0, ...samples.map((sample) => sample.livePool)),
        livePoolBusy: Math.max(0, ...samples.map((sample) => sample.livePoolBusy)),
        livePoolJoinMs: Math.max(0, ...samples.map((sample) => sample.livePoolJoinMs)),
        realtimeConnections: Math.max(0, ...samples.map((sample) => sample.live)),
        livePool: pool,
        active: Math.max(0, ...samples.map((sample) => sample.active)),
        waitingForLock: Math.max(0, ...samples.map((sample) => sample.waiting)),
        longestSampledWaitMs: Math.max(0, ...samples.map((sample) => sample.longestWaitMs)),
        blocksRead: read - (blocksBefore[0] ?? 0),
        blocksHit: hit - (blocksBefore[1] ?? 0),
      },
      slowest,
    };
  };
}

export type MachineReport = Awaited<ReturnType<Awaited<ReturnType<typeof watchMachine>>>>;

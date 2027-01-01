import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { z } from '../zod';
import { ENVIRONMENTS_DOC } from './supabase-dev-mcp';

export { supabaseProjectRefs } from './supabase-dev-mcp';

// Agents never read production data: every tool result goes to the model
// provider (docs/technical/environments.md, "Work on production"). The PreToolUse
// hook .claude/hooks/refuse-production-mcp.ts refuses an MCP tool that reaches
// the production Supabase project or returns Vercel's runtime logs, for Claude
// Code and Codex alike. A staging build's output passes (`stagingDeploymentJobs`). No agent runs the Vercel CLI at all
// (lib/security/account-sign-in.ts).

/**
 * The widest server part of an MCP tool name, `mcp__<server>__<tool>`. A server
 * name may itself contain `__`, so everything before the last `__` counts.
 */
function mcpServerOf(toolName: string): string | undefined {
  return /^mcp__(.+)__[^_]/.exec(toolName)?.[1];
}

/**
 * A server configuration as the agent resolves it: Claude Code expands
 * `${VAR}` and `${VAR:-default}`. `unresolved` reports a variable the hook
 * cannot resolve.
 */
function expandedConfig(
  config: unknown,
  env: Readonly<Record<string, string | undefined>>,
): { raw: string; text: string; unresolved: boolean } {
  let unresolved = false;
  const raw = JSON.stringify(config ?? null);
  const text = raw.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g,
    (_, name: string, fallback: string | undefined) => {
      const value = env[name] ?? fallback;
      if (value === undefined) unresolved = true;
      return value ?? '';
    },
  );
  return { raw, text, unresolved };
}

/** A configured server name as it appears in tool names. */
function toolNameServer(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, '_');
}

const serverMapSchema = z.record(z.string(), z.unknown());
const claudeConfigSchema = z.object({
  mcpServers: serverMapSchema.optional(),
  projects: z.record(z.string(), z.object({ mcpServers: serverMapSchema.optional() })).optional(),
});
const projectConfigSchema = z.object({ mcpServers: serverMapSchema.optional() });
const codexConfigSchema = z.object({ mcp_servers: serverMapSchema.optional() });

/** A config file's text, or undefined when it does not exist. */
function readOptional(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * Every MCP server configured for Claude Code (user scope, and local and
 * project scope of this project) and Codex (user and project), keyed by its
 * tool-name form. A file that
 * exists but cannot be read or parsed throws, so the caller fails closed.
 */
export function configuredMcpServers(paths: {
  claudeConfig: string;
  projectDir: string;
  projectMcp: string;
  codexConfigs: readonly string[];
}): Map<string, unknown[]> {
  const servers = new Map<string, unknown[]>();
  const add = (map: Record<string, unknown> | undefined) => {
    for (const [name, config] of Object.entries(map ?? {})) {
      const key = toolNameServer(name);
      servers.set(key, [...(servers.get(key) ?? []), config]);
    }
  };
  const claude = readOptional(paths.claudeConfig);
  if (claude !== undefined) {
    const config = claudeConfigSchema.parse(JSON.parse(claude));
    add(config.mcpServers);
    add(config.projects?.[paths.projectDir]?.mcpServers);
  }
  const project = readOptional(paths.projectMcp);
  if (project !== undefined) add(projectConfigSchema.parse(JSON.parse(project)).mcpServers);
  for (const path of paths.codexConfigs) {
    const codex = readOptional(path);
    if (codex !== undefined) add(codexConfigSchema.parse(Bun.TOML.parse(codex)).mcp_servers);
  }
  return servers;
}

/** Where Claude Code and Codex keep their MCP server configuration on this machine. */
export function mcpConfigPaths(projectDir: string): Parameters<typeof configuredMcpServers>[0] {
  const claudeDir = process.env.CLAUDE_CONFIG_DIR;
  return {
    claudeConfig: claudeDir ? join(claudeDir, '.claude.json') : join(homedir(), '.claude.json'),
    projectDir,
    projectMcp: join(projectDir, '.mcp.json'),
    codexConfigs: [
      join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'config.toml'),
      join(projectDir, '.codex', 'config.toml'),
    ],
  };
}

const INSTEAD = [
  'Agents never read production data: every tool result goes to the model provider.',
  'For PROD structure (migration ledger, schema drift against staging, advisor findings) read the log of the PROD inspection job (`gh workflow run prod-inspect.yml`).',
  'For data and schema work use the staging server `supabase` or the local stack',
  '(docs/technical/environments.md, "Which tool reaches what").',
].join(' ');

/**
 * Why an MCP tool call may not run, or undefined when it may. It refuses a
 * server whose name contains "prod", a call whose input names the production
 * ref, and a server whose expanded configuration names it. A Supabase server,
 * by name or configuration, passes only when every configuration names a
 * non-production project or a local stack; no ref, no configuration, a
 * variable it cannot resolve or an unscoped server refuses it.
 */
export function productionMcpRefusal(
  call: { tool_name: unknown; tool_input: unknown },
  context: {
    productionRef: string | undefined;
    servers: ReadonlyMap<string, readonly unknown[]> | undefined;
    env: Readonly<Record<string, string | undefined>>;
    /** Whether a deployment id is a staging build (`stagingDeploymentJobs`), asked only for a build log; undefined when unreadable. */
    isStagingBuild?: (id: string) => boolean | undefined;
  },
): string | undefined {
  const refuse = (why: string) => `Refused: ${why} ${INSTEAD}`;
  if (typeof call.tool_name !== 'string')
    return refuse('the MCP guard could not read the tool name, so it cannot rule out PROD.');
  const toolName = call.tool_name;
  const server = mcpServerOf(toolName);
  if (!server) return undefined;
  const logs = vercelLogToolRefusal(
    server,
    toolName.slice(toolName.lastIndexOf('__') + 2),
    call.tool_input,
    context.isStagingBuild,
  );
  if (logs) return logs;
  const unknown = (what: string) =>
    refuse(`the hook could not read ${what}, so it cannot tell whether "${server}" reaches PROD.`);
  if (/prod/i.test(server)) return refuse(`MCP server "${server}" is a production server by its name.`);
  const { productionRef, servers, env } = context;
  const configs = [...(servers ?? [])]
    .filter(([name]) => toolName.startsWith(`mcp__${name}__`))
    .flatMap(([, entries]) => entries.map((entry) => expandedConfig(entry, env)));
  const supabase =
    /supabase/i.test(server) || configs.some((config) => /supabase/i.test(`${config.raw} ${config.text}`));
  if (!productionRef) return supabase ? unknown(`the production ref from ${ENVIRONMENTS_DOC}`) : undefined;
  if (JSON.stringify(call.tool_input ?? null).includes(productionRef))
    return refuse(`the call to "${server}" names the production Supabase project.`);
  if (configs.some((config) => config.text.includes(productionRef)))
    return refuse(`MCP server "${server}" is configured for the production Supabase project.`);
  if (!supabase) return undefined;
  if (!servers) return unknown('the MCP server configuration');
  if (configs.length === 0) return unknown('a configuration for it');
  if (configs.some((config) => config.unresolved)) return unknown('every variable in its configuration');
  if (!configs.every((config) => scopedOutsideProduction(config.text, productionRef)))
    return refuse(
      `MCP server "${server}" names no project, so it reaches every project of the organization, PROD included. Scope it with project_ref.`,
    );
  return undefined;
}

/** Whether an expanded Supabase server configuration names only non-production projects, or a local stack. */
function scopedOutsideProduction(text: string, productionRef: string): boolean {
  const local = /\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\b/.test(text);
  if (local && !/supabase\.(?:com|co)\b/.test(text)) return true;
  const refs = [...text.matchAll(/project[_-]?ref\W{1,3}([a-z]{20})\b/gi)].map((match) => match[1]);
  return refs.length > 0 && refs.every((ref) => ref !== productionRef);
}

const LOGS_INSTEAD = [
  'Agents never read production data: every tool result goes to the model provider.',
  'For a production failure read deployment metadata (state, SHA, errorCode, errorStep, alias) and the counts of',
  'the metric vercel.request.count, grouped only by route, httpStatus, errorCode, deploymentId or serverActionName.',
  'Reproduce a build failure on staging or with `bun run build`',
  '(docs/technical/environments.md, "Which tool reaches what").',
].join(' ');

/**
 * Vercel MCP tools whose result is text the app or its build wrote: runtime
 * log lines, error clusters with sample messages, build events, request traces
 * with exception messages. No input narrows them to metadata. Runtime logs
 * filtered to preview deployments pass, since they serve staging data, and so does a
 * staging build's output (`BUILD_LOG_TOOLS`).
 */
const VERCEL_LOG_TOOLS = new Set([
  'get_runtime_logs',
  'get_runtime_errors',
  'list_deployment_events',
  'get_deployment_build_logs',
  'get_project_trace',
]);

/**
 * On a Vercel server, any tool named for logs, traces or events, so a tool Vercel
 * adds later (CI logs, agent run traces) is refused too. Only Vercel servers:
 * Supabase's `get_logs` on staging stays allowed.
 */
const VERCEL_LOG_TOOL_NAME = /(?:^|_)(?:logs?|traces?|events)(?:_|$)/;

/**
 * The metric dimensions a query may group or filter by: codes and ids, never a
 * path, a request, a client or a referrer. Vercel spells them two ways:
 * camelCase in `/metrics/v1` and the current MCP tool, snake_case in the
 * `/v2/observability` API behind the deprecated one. Every other name is refused,
 * including ones Vercel adds later.
 */
const SAFE_DIMENSIONS = new Set([
  'route',
  'httpStatus',
  'http_status',
  'errorCode',
  'error_code',
  'deploymentId',
  'deployment_id',
  'serverActionName',
  'server_action_name',
]);
/** A filter may also narrow the query to one environment. */
const FILTER_FIELDS = new Set([...SAFE_DIMENSIONS, 'environment']);

/** One filter clause: KQL (`environment:production`, `httpStatus >= 500`) or OData (`http_status ge 500`). */
const FILTER_CLAUSES = [
  /^(\w+)\s*(?::|>=|<=|>|<)\s*(?:"[^"]*"|'[^']*'|[\w.*/[\]-]+)$/,
  /^(\w+)\s+(?:eq|ne|gt|ge|lt|le)\s+(?:'(?:[^']|'')*'|"[^"]*"|[\w.-]+)$/i,
];

/** Whether a metrics filter names only FILTER_FIELDS. A clause it cannot read counts as unsafe. */
function safeFilter(filter: string): boolean {
  return filter.split(/\s+(?:and|or)\s+/i).every((part) => {
    const clause = part
      .trim()
      .replace(/^(?:not\s+|\(\s*)+/i, '')
      .replace(/(?:\s*\))+$/, '');
    const field = FILTER_CLAUSES.map((pattern) => pattern.exec(clause)?.[1]).find(Boolean);
    return field !== undefined && FILTER_FIELDS.has(field);
  });
}

/** Whether an aggregation such as `count` or `unique/<dimension>` names only a safe dimension. */
function safeAggregation(aggregation: string): boolean {
  const slash = aggregation.indexOf('/');
  return slash === -1 || SAFE_DIMENSIONS.has(aggregation.slice(slash + 1));
}

/** The deprecated tool asks for one metric, its successor for several, each with its own filter and dimensions. */
const METRIC_QUERY_TOOLS = new Set(['create_observability_query', 'query_observability_metrics']);

const metricSchema = z.object({
  filter: z.string().optional(),
  aggregation: z.string().optional(),
  dimensions: z.array(z.string()).optional(),
});
const observabilityQuerySchema = z.object({
  requestBody: metricSchema.extend({
    groupBy: z.array(z.string()).optional(),
    metrics: z.record(z.string(), metricSchema).optional(),
  }),
});

/** Why an MCP metrics query could return request data: a dimension, filter or aggregation outside the allowlist. */
function observabilityQueryRefusal(input: unknown): string | undefined {
  const query = observabilityQuerySchema.safeParse(input);
  if (!query.success) return 'the guard could not read the query, so it cannot rule out request data.';
  const { groupBy = [], metrics = {}, ...single } = query.data.requestBody;
  if (!groupBy.every((dimension) => SAFE_DIMENSIONS.has(dimension)))
    return `the query groups by a dimension outside ${[...SAFE_DIMENSIONS].join(', ')}.`;
  for (const { filter, aggregation, dimensions = [] } of [single, ...Object.values(metrics)]) {
    if (filter !== undefined && filter.trim() !== '' && !safeFilter(filter))
      return 'the query filters on a dimension outside the allowed ones, or in a form the guard cannot read.';
    if (
      (aggregation !== undefined && !safeAggregation(aggregation)) ||
      !dimensions.every((dimension) => SAFE_DIMENSIONS.has(dimension))
    )
      return 'the query aggregates over a dimension outside the allowed ones.';
  }
  return undefined;
}

/** Vercel MCP tools that return one deployment's build output. */
const BUILD_LOG_TOOLS = new Set(['list_deployment_events', 'get_deployment_build_logs']);

/** A deployment id, never a hostname: an alias can point at a production deployment. */
const DEPLOYMENT_ID = /^dpl_[A-Za-z0-9]+$/;

const STAGING_PAGE_SIZE = 20;

/** Filter before taking the first page. Pushes update staging's backend without building the app. */
export const STAGING_DISPATCHES = `repos/werk-flow/werkflow-app/actions/workflows/staging.yml/runs?event=workflow_dispatch&branch=main&per_page=${STAGING_PAGE_SIZE}`;

const stagingDispatchesSchema = z.object({
  total_count: z.number().int().nonnegative(),
  workflow_runs: z.array(
    z.object({
      path: z.literal('.github/workflows/staging.yml'),
      event: z.literal('workflow_dispatch'),
      head_branch: z.literal('main'),
      node_id: z.string().min(1),
    }),
  ),
});

/** GitHub's REST run node ids for the batched annotation lookup. */
export function stagingDispatchIds(answer: unknown): string[] | undefined {
  const parsed = stagingDispatchesSchema.safeParse(answer);
  if (!parsed.success) return undefined;
  const { total_count, workflow_runs } = parsed.data;
  if (workflow_runs.length !== Math.min(total_count, STAGING_PAGE_SIZE)) return undefined;
  const ids = workflow_runs.map((run) => run.node_id);
  return new Set(ids).size === ids.length ? ids : undefined;
}

/** Read the Deploy staging annotations for those dispatches in one request. */
export const STAGING_DEPLOYMENTS_QUERY = `query($ids: [ID!]!) {
  nodes(ids: $ids) { ... on WorkflowRun {
    id databaseId event workflow { resourcePath }
    checkSuite { branch { name } checkRuns(first: 5, filterBy: { checkName: "Deploy staging" }) { nodes {
      databaseId name annotations(first: 20) { nodes { message } }
    } } }
  } }
}`;

/** The REST path of a staging run's Actions jobs, every attempt's, for `confirmedStagingJob`. */
export function stagingJobsPath(run: number): string {
  return `repos/werk-flow/werkflow-app/actions/runs/${run}/jobs?filter=all&per_page=100`;
}

// Reject partial GraphQL responses that include errors alongside data.
const stagingAnswerSchema = z.strictObject({
  data: z.object({
    nodes: z.array(
      z.object({
        id: z.string(),
        databaseId: z.number(),
        event: z.literal('workflow_dispatch'),
        workflow: z.object({
          resourcePath: z.literal('/werk-flow/werkflow-app/actions/workflows/staging.yml'),
        }),
        checkSuite: z.object({
          branch: z.object({ name: z.literal('main') }),
          checkRuns: z.object({
            nodes: z.array(
              z.object({
                databaseId: z.number(),
                name: z.string(),
                annotations: z.object({ nodes: z.array(z.object({ message: z.string() })) }),
              }),
            ),
          }),
        }),
      }),
    ),
  }),
});

/** A check run that claims to be a staging run's `Deploy staging` job. */
export type StagingJob = { run: number; job: number };

/**
 * The deployments that `Deploy staging` check runs of the staging workflow name,
 * each with the run and check run that name it, from GitHub's answer to
 * STAGING_DEPLOYMENTS_QUERY; undefined when the answer has another shape or comes
 * from another workflow. .github/scripts/staging-deploy.sh creates only preview
 * deployments of main and annotates its job with each one's id. A dispatch on
 * main runs main's merged workflow, never a pull request's copy.
 * Check runs and their annotations can be written through the Checks API, so a
 * found id is only a candidate: it counts once `confirmedStagingJob` proves its
 * check run is the run's own Actions job, `stagingScriptsCurrent` proves the job
 * ran scripts that keep Vercel's text out of its log's line starts, and
 * `stagingDeploymentLogged` finds the id in that log, which only the job writes.
 */
export function stagingDeploymentJobs(
  answer: unknown,
  ids: readonly string[],
): Map<string, StagingJob[]> | undefined {
  const parsed = stagingAnswerSchema.safeParse(answer);
  if (!parsed.success) return undefined;
  const runs = parsed.data.data.nodes;
  if (runs.length !== ids.length || runs.some((run, i) => run.id !== ids[i])) return undefined;
  const found = new Map<string, StagingJob[]>();
  for (const run of runs) {
    for (const job of run.checkSuite.checkRuns.nodes)
      if (job.name === 'Deploy staging')
        for (const { message } of job.annotations.nodes)
          for (const [id] of message.matchAll(/\bdpl_[A-Za-z0-9]+\b/g))
            found.set(id, [...(found.get(id) ?? []), { run: run.databaseId, job: job.databaseId }]);
  }
  return found;
}

const stagingJobsSchema = z.object({
  jobs: z.array(
    z.object({
      id: z.number(),
      run_id: z.number(),
      name: z.string(),
      head_branch: z.string().nullable(),
      head_sha: z.string().regex(/^[0-9a-f]{40}$/),
    }),
  ),
});

/**
 * The commit of the job, when GitHub's answer for `stagingJobsPath(job.run)`
 * lists the check run as that run's own `Deploy staging` job on main; null when
 * it does not, undefined when the answer has another shape. Only GitHub Actions
 * lists a run's jobs, and a job's id is its check run's id; a check run another
 * workflow added is no job of the run.
 */
export function confirmedStagingJob(answer: unknown, job: StagingJob): string | null | undefined {
  const parsed = stagingJobsSchema.safeParse(answer);
  if (!parsed.success) return undefined;
  const listed = parsed.data.jobs.find(
    (candidate) =>
      candidate.id === job.job &&
      candidate.run_id === job.run &&
      candidate.name === 'Deploy staging' &&
      candidate.head_branch === 'main',
  );
  return listed ? listed.head_sha : null;
}

/**
 * The lines a Deploy staging job's scripts must hold for its log to count. Before
 * them, vercel-api.sh printed Vercel's error text as it came, so a job of an older
 * commit, or a rerun of one, could print any line; the guard refuses its log.
 */
export const STAGING_SCRIPT_MARKS = [
  { path: '.github/scripts/vercel-api.sh', mark: `LC_ALL=C tr -cs "A-Za-z0-9 .,:;_()/'-" ' '` },
  { path: '.github/scripts/staging-deploy.sh', mark: '[[ "$id" =~ ^dpl_[A-Za-z0-9]+$ ]]' },
] as const;

/** The REST path of a script at a commit, read raw, for `stagingScriptsCurrent`. */
export function stagingScriptPath(path: string, sha: string): string {
  return `repos/werk-flow/werkflow-app/contents/${path}?ref=${sha}`;
}

/**
 * Whether each of STAGING_SCRIPT_MARKS' scripts, in their order and as read at the
 * job's commit, holds its line; undefined when one could not be read.
 */
export function stagingScriptsCurrent(scripts: readonly (string | undefined)[]): boolean | undefined {
  if (scripts.length !== STAGING_SCRIPT_MARKS.length || scripts.some((script) => script === undefined))
    return undefined;
  return STAGING_SCRIPT_MARKS.every(({ mark }, index) => scripts[index]?.includes(mark) === true);
}

/** The REST path of a job's log, for `stagingDeploymentLogged`. */
export function stagingJobLogPath(job: number): string {
  return `repos/werk-flow/werkflow-app/actions/jobs/${job}/logs`;
}

/** The line .github/scripts/staging-deploy.sh prints for each deployment it creates, after the runner's timestamp. */
const DEPLOYMENT_LINE =
  /^\d{4}-\d\d-\d\dT[\d:.]+Z (?:##\[notice\])?Staging deployment (dpl_[A-Za-z0-9]+) of ([0-9a-f]{40})\.\r?$/;

/**
 * Whether a confirmed `Deploy staging` job's log holds the line its script
 * prints on creating deployment `id` of the job's commit `sha`. A log line holds
 * what the job printed, never an annotation added later.
 */
export function stagingDeploymentLogged(log: string, id: string, sha: string): boolean {
  return log.split('\n').some((line) => {
    const match = DEPLOYMENT_LINE.exec(line);
    return match !== null && match[1] === id && match[2] === sha;
  });
}

/** Why a build log call is not a staging build's, or undefined when it is. */
function buildLogRefusal(
  tool: string,
  input: unknown,
  isStagingBuild: ((id: string) => boolean | undefined) | undefined,
): string | undefined {
  const id: unknown = typeof input === 'object' && input !== null ? Reflect.get(input, 'idOrUrl') : undefined;
  const only =
    'Only a staging build passes: the deployment id (dpl_...) that a Deploy staging job of staging.yml on main annotated.';
  if (typeof id !== 'string' || !DEPLOYMENT_ID.test(id))
    return `"${tool}" names no deployment id, so the hook cannot tell a staging build from production. ${only}`;
  const staging = isStagingBuild?.(id);
  if (staging === undefined)
    return `the hook could not read staging's deployments from GitHub, so it cannot tell whether ${id} is a staging build. ${only}`;
  return staging ? undefined : `"${tool}" returns build output, and ${id} is no staging build. ${only}`;
}

/** Vercel MCP tools that return an environment variable's decrypted value. */
const VALUE_TOOLS = new Set(['get_project_env', 'get_shared_env_var']);

/** Why a Vercel MCP tool call would return PROD log text, request data or a secret value, or undefined. */
function vercelLogToolRefusal(
  server: string,
  connectorTool: string,
  input: unknown,
  isStagingBuild: ((id: string) => boolean | undefined) | undefined,
): string | undefined {
  // A connected-app server names its tools after the app: `mcp__codex_apps__vercel_get_project_env`.
  const vercel = /vercel/i.test(server) || /^vercel_/i.test(connectorTool);
  const tool = connectorTool.replace(/^vercel_/i, '');
  const refuse = (why: string) => `Refused: ${why} ${LOGS_INSTEAD}`;
  const field = (name: string): unknown =>
    typeof input === 'object' && input !== null ? Reflect.get(input, name) : undefined;
  const decrypt = field('decrypt');
  if (
    VALUE_TOOLS.has(tool) ||
    (tool === 'filter_project_envs' && decrypt !== undefined && decrypt !== false && decrypt !== 'false')
  )
    return refuse(
      `"${tool}" returns an environment value, which may be a production secret; list names only.`,
    );
  const preview = field('environment') === 'preview';
  if (BUILD_LOG_TOOLS.has(tool)) {
    const build = buildLogRefusal(tool, input, isStagingBuild);
    return build && refuse(build);
  }
  const logTool = VERCEL_LOG_TOOLS.has(tool) || (vercel && VERCEL_LOG_TOOL_NAME.test(tool));
  if (logTool && !(tool === 'get_runtime_logs' && preview))
    return refuse(`"${tool}" returns log text from production, not metadata.`);
  if (vercel && /(?:^|_)pageviews$/.test(tool))
    return refuse(`"${tool}" can break down or filter production visits by request path.`);
  const query = METRIC_QUERY_TOOLS.has(tool) ? observabilityQueryRefusal(input) : undefined;
  return query && refuse(query);
}

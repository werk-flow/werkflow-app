// Rule test: an agent's MCP tool never reaches the production Supabase project, and no MCP tool
// returns production log text.
// check:changed scans .github/workflows/release.yml .mcp.json .codex/config.toml .claude/settings.json .github/scripts/vercel-api.sh .github/scripts/staging-deploy.sh
import { expect, test } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { PRODUCTION_SUPABASE } from '../../scripts/phone-production';
import { z } from '../zod';

import {
  confirmedStagingJob,
  configuredMcpServers,
  productionMcpRefusal,
  stagingDeploymentJobs,
  stagingDeploymentLogged,
  stagingDispatchIds,
  STAGING_SCRIPT_MARKS,
  stagingScriptsCurrent,
  supabaseProjectRefs,
} from './production-access';
import { temporaryDirectory } from '../testing/temporary-directory';
import { WORKFLOWS_FOLDER } from '../testing/ci-workflow';

const repositoryRoot = resolve(import.meta.dir, '../..');
const PROD = 'prodprodprodprodprod';
const DEV = 'devdevdevdevdevdevde';
const servers = new Map<string, unknown[]>([
  ['supabase', [{ type: 'http', url: `https://mcp.supabase.com/mcp?project_ref=${DEV}` }]],
  ['database', [{ type: 'http', url: `https://mcp.supabase.com/mcp?project_ref=${PROD}&read_only=true` }]],
  ['pg', [{ command: 'npx', args: ['@supabase/mcp-server-supabase', `--project-ref=${PROD}`] }]],
  ['team__db', [{ type: 'http', url: `https://mcp.supabase.com/mcp?project_ref=${PROD}` }]],
  ['expanded', [{ type: 'http', url: 'https://mcp.supabase.com/mcp?project_ref=${TARGET_REF}' }]],
  ['defaulted', [{ type: 'http', url: `https://mcp.supabase.com/mcp?project_ref=\${MISSING:-${PROD}}` }]],
  ['unresolved', [{ type: 'http', url: 'https://mcp.supabase.com/mcp?project_ref=${MISSING}' }]],
  ['supabase_alt', [{ type: 'http', url: '${ENDPOINT}' }]],
  ['neutral', [{ type: 'http', url: `https://mcp.supabase.com/mcp?project_ref=${DEV}` }]],
  ['supabase_local', [{ type: 'http', url: 'http://127.0.0.1:54321/mcp' }]],
  ['supabase_stdio', [{ command: 'npx', args: ['@supabase/mcp-server-supabase', '--project-ref', DEV] }]],
  ['supabase_org', [{ type: 'http', url: 'https://mcp.supabase.com/mcp' }]],
  ['supabase_unscoped', [{ command: 'npx', args: ['@supabase/mcp-server-supabase'] }]],
  ['supabase_empty', [{}]],
  ['search', [{ type: 'http', url: 'https://search.example.test/mcp?key=${MISSING}' }]],
]);
const env = { TARGET_REF: PROD };
const context = { productionRef: PROD, servers, env };
const refusal = (
  tool_name: string,
  tool_input: unknown = {},
  given: Parameters<typeof productionMcpRefusal>[1] = context,
) => productionMcpRefusal({ tool_name, tool_input }, given);

test('the cloud-backend table of the environments doc yields both Supabase refs', () => {
  const refs = supabaseProjectRefs(repositoryRoot);
  expect(refs?.production).toMatch(/^[a-z]{20}$/);
  expect(refs?.dev).toMatch(/^[a-z]{20}$/);
  // The other homes of the production ref agree with the doc the guard reads.
  expect(PRODUCTION_SUPABASE).toBe(`https://${refs?.production}.supabase.co`);
  for (const file of ['eslint.config.mjs', `${WORKFLOWS_FOLDER}/release.yml`])
    expect(readFileSync(resolve(repositoryRoot, file), 'utf8'), file).toContain(
      refs?.production ?? 'missing',
    );
});

test('DEV, local and unrelated MCP tools pass', () => {
  expect(refusal('mcp__supabase__execute_sql', { query: 'select 1' })).toBeUndefined();
  expect(refusal('mcp__supabase__list_migrations')).toBeUndefined();
  // The Vercel log-name rule leaves DEV Supabase logs alone.
  expect(refusal('mcp__supabase__get_logs', { service: 'api' })).toBeUndefined();
  expect(refusal('mcp__t3-code__task_status', { taskId: 'a' })).toBeUndefined();
  // "prod" in the tool part names no server.
  expect(refusal('mcp__shop__list_products')).toBeUndefined();
  expect(refusal('Bash', { command: `echo ${PROD}` })).toBeUndefined();
});

test('a Supabase server whose project the hook cannot establish is refused', () => {
  // No configuration entry: the org-wide connector or a server from a scope the hook does not read.
  expect(refusal('mcp__claude_ai_Supabase__list_tables', { project_id: DEV })).toContain(
    'cannot tell whether',
  );
  expect(refusal('mcp__supabase__execute_sql', {}, { ...context, servers: new Map() })).toContain(
    'cannot tell whether',
  );
  // Without the ref, the configuration still marks a neutral name as Supabase.
  expect(refusal('mcp__neutral__execute_sql', {}, { ...context, productionRef: undefined })).toContain(
    'cannot tell whether',
  );
  expect(refusal('mcp__neutral__execute_sql')).toBeUndefined();
});

test('a Supabase server passes only when its configuration names a non-production project or a local stack', () => {
  for (const tool of ['mcp__supabase_local__execute_sql', 'mcp__supabase_stdio__execute_sql'])
    expect(refusal(tool), tool).toBeUndefined();
  for (const tool of [
    'mcp__supabase_org__list_projects',
    'mcp__supabase_unscoped__list_projects',
    'mcp__supabase_empty__list_projects',
  ])
    expect(refusal(tool), tool).toContain('names no project');
});

test('a call without a tool name is refused', () => {
  for (const tool_name of [undefined, 7, null])
    expect(productionMcpRefusal({ tool_name, tool_input: {} }, context)).toContain(
      'could not read the tool name',
    );
});

test('a server named for production is refused, whatever its tool', () => {
  for (const tool of [
    'mcp__supabase-prod-readonly__execute_sql',
    'mcp__supabase-prod-readonly__list_tables',
    'mcp__PROD_db__query',
    'mcp__claude_ai_Supabase_Production__get_advisors',
  ])
    expect(refusal(tool), tool).toContain('production server by its name');
});

test('a call whose input names the production ref is refused', () => {
  expect(refusal('mcp__claude_ai_Supabase__execute_sql', { project_id: PROD, query: 'select 1' })).toContain(
    'names the production Supabase project',
  );
  expect(refusal('mcp__fetch__get', { url: `https://${PROD}.supabase.co/rest/v1/jobs` })).toContain(
    'names the production Supabase project',
  );
});

test('a server configured for the production ref is refused under any name', () => {
  expect(refusal('mcp__database__execute_sql')).toContain('configured for the production Supabase project');
  expect(refusal('mcp__pg__list_tables')).toContain('configured for the production Supabase project');
  // A server name may contain `__`.
  expect(refusal('mcp__team__db__execute_sql')).toContain('configured for the production Supabase project');
  expect(refusal('mcp__db__prod__execute_sql')).toContain('production server by its name');
});

test('a server configuration is judged as the agent expands its variables', () => {
  for (const tool of ['mcp__expanded__execute_sql', 'mcp__defaulted__execute_sql'])
    expect(refusal(tool), tool).toContain('configured for the production Supabase project');
  expect(refusal('mcp__expanded__execute_sql', {}, { ...context, env: { TARGET_REF: DEV } })).toBeUndefined();
  expect(refusal('mcp__unresolved__execute_sql')).toContain('cannot tell whether');
  // The variable hides the whole target; the server name still marks it as Supabase.
  expect(refusal('mcp__supabase_alt__execute_sql')).toContain('cannot tell whether');
  expect(refusal('mcp__search__query')).toBeUndefined();
});

test('without the ref or the server configuration, every Supabase server is refused', () => {
  for (const given of [
    { productionRef: undefined, servers, env },
    { productionRef: PROD, servers: undefined, env },
  ]) {
    expect(refusal('mcp__supabase__execute_sql', {}, given)).toContain('cannot tell whether');
    expect(refusal('mcp__t3-code__task_status', {}, given)).toBeUndefined();
  }
  // The input still names PROD when the configuration is unreadable.
  expect(
    refusal(
      'mcp__fetch__get',
      { url: `https://${PROD}.supabase.co/rest/v1/jobs` },
      { productionRef: PROD, servers: undefined, env },
    ),
  ).toContain('names the production Supabase project');
});

test('the refusal names the structure-only path and the DEV server', () => {
  const reason = refusal('mcp__supabase-prod-readonly__execute_sql');
  expect(reason).toContain('gh workflow run prod-inspect.yml');
  expect(reason).toContain('the DEV server `supabase`');
});

const VERCEL = 'mcp__claude_ai_Vercel__';
const scope = { projectId: 'prj_a', teamId: 'team_a' };

test('a Vercel tool that returns log text from production is refused', () => {
  for (const [tool, input] of [
    ['get_runtime_logs', scope],
    ['get_runtime_logs', { ...scope, environment: 'production' }],
    ['get_runtime_logs', { ...scope, group_by: 'level' }],
    ['get_runtime_errors', scope],
    // Named for logs, traces or events on a Vercel server, including tools Vercel adds later.
    ['get_agent_run_trace', scope],
    ['get_vercel_ci_invocation_logs', scope],
    ['get_vercel_ci_task_run_logs', scope],
    ['get_session_command_logs', scope],
    ['list_user_events', scope],
    ['get_project_trace', { ...scope, requestId: 'r' }],
  ] as const) {
    const reason = refusal(`${VERCEL}${tool}`, input);
    expect(reason, tool).toContain(`"${tool}" returns log text from production`);
    expect(reason, tool).toContain('vercel.request.count');
  }
  // Any server's tool of that name.
  expect(refusal('mcp__vercel__get_runtime_errors', scope)).toContain('returns log text');
});

test('a Vercel tool that returns a decrypted environment value is refused', () => {
  for (const [tool, input] of [
    ['get_project_env', { idOrName: 'prj_a', id: 'env_a' }],
    ['get_shared_env_var', { id: 'env_a' }],
    ['filter_project_envs', { idOrName: 'prj_a', decrypt: 'true' }],
    ['filter_project_envs', { idOrName: 'prj_a', decrypt: true }],
  ] as const)
    expect(refusal(`${VERCEL}${tool}`, input), tool).toContain('returns an environment value');
  // A connected app prefixes its tool names with the app's.
  for (const tool of ['vercel_get_project_env', 'vercel_get_shared_env_var'])
    expect(refusal(`mcp__codex_apps__${tool}`, { id: 'env_a' }), tool).toContain(
      'returns an environment value',
    );
  expect(
    refusal('mcp__codex_apps__vercel_filter_project_envs', { idOrName: 'prj_a', decrypt: 'true' }),
  ).toContain('returns an environment value');
  expect(refusal('mcp__codex_apps__vercel_get_runtime_logs', scope)).toContain('returns log text');
  for (const decrypt of [undefined, 'false', false])
    expect(
      refusal(`${VERCEL}filter_project_envs`, { idOrName: 'prj_a', decrypt }),
      String(decrypt),
    ).toBeUndefined();
});

// The allowed dimensions in both spellings Vercel accepts: camelCase (/metrics/v1) and
// snake_case (the /v2/observability API behind the MCP tool).
const SAFE = ['route', 'httpStatus', 'errorCode', 'deploymentId', 'serverActionName'];
const SAFE_SNAKE = ['route', 'http_status', 'error_code', 'deployment_id', 'server_action_name'];

test('a metrics query may group and filter only by the allowed dimensions', () => {
  const query = (body: Record<string, unknown>) =>
    refusal(`${VERCEL}create_observability_query`, {
      requestBody: { metric: 'vercel.request.count', ...body },
    });
  for (const body of [
    { groupBy: ['request_path'] },
    { groupBy: ['requestPath'] },
    { groupBy: ['route', 'client_user_agent'] },
    // A dimension the guard has never heard of is refused too.
    { groupBy: ['someNewDimension'] },
    { groupBy: ['route', 7] },
    { filter: "request_path eq '/kunden'" },
    { filter: "environment eq 'production' and request_id eq 'x'" },
    { filter: 'environment:production AND requestPath:/kunden' },
    { filter: "contains(request_path, 'x')" },
    { aggregation: 'unique/client_ip' },
  ])
    expect(query(body), JSON.stringify(body)).toContain('Refused:');
  expect(refusal(`${VERCEL}create_observability_query`, { teamId: 't' })).toContain(
    'could not read the query',
  );
  for (const groupBy of [SAFE, SAFE_SNAKE]) expect(query({ groupBy }), groupBy.join()).toBeUndefined();
  for (const filter of [
    "environment eq 'production'",
    "environment eq 'production' and http_status ge 500",
    'environment:production AND httpStatus >= 500',
    'deploymentId:dpl_a AND httpStatus >= 500',
    '(route:"/anfragen/[requestId]" OR errorCode:FUNCTION_INVOCATION_TIMEOUT)',
  ])
    expect(query({ filter, groupBy: ['route'], aggregation: 'count' }), filter).toBeUndefined();
});

/** The nth workflow run has id 100 + n and check run id 200 + n. */
const stagingAnswer = (
  runs: { event: string; branch: string | null; job: string; annotations: string[] }[],
  path = '/werk-flow/werkflow-app/actions/workflows/staging.yml',
) => ({
  data: {
    nodes: runs.map((run, index) => ({
      id: `WFR_${100 + index}`,
      workflow: { resourcePath: path },
      databaseId: 100 + index,
      event: run.event,
      checkSuite: {
        branch: run.branch === null ? null : { name: run.branch },
        checkRuns: {
          nodes: [
            {
              databaseId: 200 + index,
              name: run.job,
              annotations: { nodes: run.annotations.map((message) => ({ message })) },
            },
          ],
        },
      },
    })),
  },
});

const DEPLOY = { event: 'workflow_dispatch', branch: 'main', job: 'Deploy staging' };
const RUNS = [
  { ...DEPLOY, annotations: ['Staging deployment dpl_staged of abc.'] },
  { ...DEPLOY, annotations: ['The staging build dpl_red ended ERROR.'] },
  { ...DEPLOY, job: 'Migrate DEV', annotations: ['dpl_migrate'] },
];
const STAGED = stagingAnswer(RUNS);
const IDS = STAGED.data.nodes.map((run) => run.id);

/** GitHub's answer for a staging run's jobs: the Actions jobs of runs 100 and 101, as RUNS names them. */
const MAIN_SHA = 'a'.repeat(40);
const JOBS = {
  jobs: [
    { id: 199, run_id: 100, name: 'Migrate DEV', head_branch: 'main', head_sha: MAIN_SHA },
    { id: 200, run_id: 100, name: 'Deploy staging', head_branch: 'main', head_sha: MAIN_SHA },
    { id: 201, run_id: 101, name: 'Deploy staging', head_branch: 'main', head_sha: MAIN_SHA },
  ],
};
/** Job 201's log: the line staging-deploy.sh prints for dpl_red, then its error. */
const LOG = [
  `2026-12-21T08:41:02.1000000Z HEAD is now at aaaaaaa Staging deployment dpl_production of ${MAIN_SHA}.`,
  `2026-12-21T08:49:38.1909227Z ##[notice]Staging deployment dpl_red of ${MAIN_SHA}.`,
  '2026-12-21T08:52:11.3633222Z ##[error]The staging build dpl_red ended ERROR.',
].join('\r\n');

const dispatchRow = (node_id: string) => ({
  node_id,
  event: 'workflow_dispatch',
  head_branch: 'main',
  path: '.github/workflows/staging.yml',
});

test('staging requires a complete first page of distinct dispatches', () => {
  const ids = Array.from({ length: 20 }, (_, i) => `WFR_${i}`);
  const read = (total_count: unknown, rows: string[]) =>
    stagingDispatchIds({ total_count, workflow_runs: rows.map(dispatchRow) });
  expect(read(2, ['a'])).toBeUndefined();
  expect(read(1, ['a', 'b'])).toBeUndefined();
  expect(read(2, ['a', 'a'])).toBeUndefined();
  expect(read(25, ids)).toEqual(ids);
  expect(read(0, [])).toEqual([]);
  for (const count of [undefined, -1, 25.5, '25']) expect(read(count, ids)).toBeUndefined();
});

test('the hook finds a staging dispatch behind 100 newer pushes to main and refuses a partial page', () => {
  const { call, writePage, nodes } = stagingHook();
  const staging = call('dpl_red');
  expect(staging.exitCode, staging.output).toBe(0);
  writePage(0, []);
  const empty = call('dpl_red');
  expect(empty.exitCode, empty.output).toBe(2);
  expect(empty.output).toContain('dpl_red is no staging build');
  writePage(2, nodes.slice(1, 2));
  const partial = call('dpl_red');
  expect(partial.exitCode, partial.output).toBe(2);
  expect(partial.output).toContain("could not read staging's deployments");
});

test("only ids that the staging workflow's Deploy staging check runs annotated on main are candidates", () => {
  const found = stagingDeploymentJobs(STAGED, IDS);
  expect([...(found?.keys() ?? [])].sort()).toEqual(['dpl_red', 'dpl_staged']);
  expect(found?.get('dpl_red')).toEqual([{ run: 101, job: 201 }]);
  for (const answer of [
    null,
    {},
    { data: { nodes: [null, ...STAGED.data.nodes.slice(1)] } },
    { data: { nodes: [...STAGED.data.nodes, ...STAGED.data.nodes] } },
    { errors: [{ message: 'rate limited' }] },
    { ...STAGED, errors: [{ message: 'partial response' }] },
    stagingAnswer(RUNS.slice(1)),
    stagingAnswer(RUNS.map((run) => ({ ...run, event: 'push' }))),
    stagingAnswer(RUNS.map((run) => ({ ...run, event: 'pull_request' }))),
    stagingAnswer(RUNS.map((run) => ({ ...run, branch: 'feature' }))),
    stagingAnswer(RUNS.map((run) => ({ ...run, branch: null }))),
    stagingAnswer(RUNS, '/werk-flow/werkflow-app/actions/workflows/ci.yml'),
    stagingAnswer(RUNS, '/someone/fork/actions/workflows/staging.yml'),
  ])
    expect(stagingDeploymentJobs(answer, IDS)).toBeUndefined();
  expect(stagingDeploymentJobs(STAGED, IDS.toReversed())).toBeUndefined();
});

// Another workflow's token can add a check run named Deploy staging to a staging run's check suite.
test("a candidate counts only when GitHub lists its check run as that run's own Deploy staging job on main", () => {
  expect(confirmedStagingJob(JOBS, { run: 100, job: 200 })).toBe(MAIN_SHA);
  for (const job of [
    { run: 100, job: 299 }, // a check run the run's jobs do not list: added through the API
    { run: 101, job: 200 }, // a job of another run
    { run: 100, job: 199 }, // another job of the run
  ])
    expect(confirmedStagingJob(JOBS, job), JSON.stringify(job)).toBeNull();
  const onFeature = {
    jobs: [{ id: 200, run_id: 100, name: 'Deploy staging', head_branch: 'feature', head_sha: MAIN_SHA }],
  };
  expect(confirmedStagingJob(onFeature, { run: 100, job: 200 })).toBeNull();
});

// Before these lines, a job's scripts let Vercel's error text print any log line.
test("main's staging scripts hold the lines that make their job's log count", () => {
  const scripts = STAGING_SCRIPT_MARKS.map(({ path }) => readFileSync(join(repositoryRoot, path), 'utf8'));
  expect(stagingScriptsCurrent(scripts)).toBe(true);
  expect(stagingScriptsCurrent([scripts[0], 'echo old'])).toBe(false);
  expect(stagingScriptsCurrent([scripts[0], undefined])).toBeUndefined();
  expect(stagingScriptsCurrent([scripts[0]])).toBeUndefined();
});

// The Checks API can add annotations to a job's check run; only the job writes its log.
test("a candidate counts only when its job's log holds the deploy line for that id and the job's commit", () => {
  expect(stagingDeploymentLogged(LOG, 'dpl_red', MAIN_SHA)).toBe(true);
  expect(stagingDeploymentLogged(LOG.replace('##[notice]', ''), 'dpl_red', MAIN_SHA)).toBe(true);
  // Named only mid-line, by a commit subject; another commit; an error line alone.
  expect(stagingDeploymentLogged(LOG, 'dpl_production', MAIN_SHA)).toBe(false);
  expect(stagingDeploymentLogged(LOG, 'dpl_red', 'b'.repeat(40))).toBe(false);
  expect(stagingDeploymentLogged(LOG.split('\r\n')[2] ?? '', 'dpl_red', MAIN_SHA)).toBe(false);
  // An answer of another shape proves nothing either way: the hook refuses as unreadable.
  for (const answer of [null, { message: 'Not Found' }])
    expect(confirmedStagingJob(answer, { run: 100, job: 200 })).toBeUndefined();
});

test("a build log passes only for a staging build's id; a production deployment stays refused", () => {
  const withStaging = { ...context, isStagingBuild: (id: string) => ['dpl_staged', 'dpl_red'].includes(id) };
  for (const tool of [
    'list_deployment_events',
    'get_deployment_build_logs',
    'vercel_list_deployment_events',
  ]) {
    const server = tool.startsWith('vercel_') ? 'mcp__codex_apps__' : VERCEL;
    expect(
      refusal(`${server}${tool}`, { idOrUrl: 'dpl_staged', builds: 1 }, withStaging),
      tool,
    ).toBeUndefined();
    expect(refusal(`${server}${tool}`, { idOrUrl: 'dpl_red' }, withStaging), tool).toBeUndefined();
    const production = refusal(`${server}${tool}`, { idOrUrl: 'dpl_production', builds: 1 }, withStaging);
    expect(production, tool).toContain('dpl_production is no staging build');
    expect(production, tool).toContain('vercel.request.count');
    // A hostname may be an alias of production; no id at all names nothing the hook can check.
    for (const input of [{ idOrUrl: 'app.werk-flow.app' }, { idOrUrl: 'dpl_staged.vercel.app' }, {}, null])
      expect(refusal(`${server}${tool}`, input, withStaging), tool).toContain('names no deployment id');
    // GitHub unreadable, or no reader at all: the hook cannot tell, so it refuses.
    for (const given of [{ ...context, isStagingBuild: () => undefined }, context])
      expect(refusal(`${server}${tool}`, { idOrUrl: 'dpl_staged' }, given), tool).toContain(
        "could not read staging's deployments",
      );
  }
  // Other log tools stay refused, whatever deployment they name.
  expect(
    refusal(`${VERCEL}get_runtime_errors`, { ...scope, deploymentId: 'dpl_staged' }, withStaging),
  ).toContain('returns log text from production');
});

test('deployment metadata, aggregated counts and preview logs pass', () => {
  for (const [tool, input] of [
    ['list_deployments', { ...scope, target: 'production' }],
    ['get_deployment', { idOrUrl: 'dpl_a' }],
    ['list_deployment_aliases', { id: 'dpl_a' }],
    ['get_project', scope],
    ['get_observability_schema', {}],
    ['get_runtime_logs', { ...scope, environment: 'preview' }],
  ] as const)
    expect(refusal(`${VERCEL}${tool}`, input), tool).toBeUndefined();
});

test('servers come from every Claude Code and Codex scope, keyed as in tool names', () => {
  const dir = temporaryDirectory('mcp-config-');
  writeFileSync(
    join(dir, 'claude.json'),
    JSON.stringify({
      mcpServers: { supabase: { url: 'user' } },
      projects: {
        '/repo': { mcpServers: { 'claude.ai Db': { url: 'local' } } },
        // Another project's local server of the same name does not apply here.
        '/other': { mcpServers: { supabase: { url: 'other project' } } },
      },
    }),
  );
  writeFileSync(join(dir, 'mcp.json'), JSON.stringify({ mcpServers: { supabase: { url: 'project' } } }));
  writeFileSync(join(dir, 'config.toml'), '[mcp_servers.codex-db]\nurl = "codex"\n');
  const found = configuredMcpServers({
    claudeConfig: join(dir, 'claude.json'),
    projectDir: '/repo',
    projectMcp: join(dir, 'mcp.json'),
    codexConfigs: [join(dir, 'config.toml'), join(dir, 'missing.toml')],
  });
  expect(Object.fromEntries(found)).toEqual({
    supabase: [{ url: 'user' }, { url: 'project' }],
    claude_ai_Db: [{ url: 'local' }],
    'codex-db': [{ url: 'codex' }],
  });
  writeFileSync(join(dir, 'mcp.json'), '{ not json');
  expect(() =>
    configuredMcpServers({
      claudeConfig: join(dir, 'claude.json'),
      projectDir: '/repo',
      projectMcp: join(dir, 'mcp.json'),
      codexConfigs: [],
    }),
  ).toThrow();
});

test('the hook refuses PROD MCP calls with the reason and lets DEV calls through', () => {
  const production = supabaseProjectRefs(repositoryRoot)?.production ?? 'missing';
  const home = temporaryDirectory('mcp-hook-');
  mkdirSync(join(home, 'project'));
  writeFileSync(
    join(home, '.claude.json'),
    JSON.stringify({
      mcpServers: {
        db: { url: `https://mcp.supabase.com/mcp?project_ref=${production}` },
        supabase: {
          url: `https://mcp.supabase.com/mcp?project_ref=${supabaseProjectRefs(repositoryRoot)?.dev}`,
        },
      },
    }),
  );
  const script = resolve(repositoryRoot, '.claude/hooks/refuse-production-mcp.ts');
  const call = (stdin: string) => {
    const result = Bun.spawnSync({
      cmd: [process.execPath, script],
      stdin: Buffer.from(stdin),
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        ...process.env,
        CLAUDE_CONFIG_DIR: home,
        CODEX_HOME: home,
        CLAUDE_PROJECT_DIR: join(home, 'project'),
      },
    });
    return { exitCode: result.exitCode, output: `${result.stdout.toString()}${result.stderr.toString()}` };
  };
  const mcp = (tool_name: string, tool_input: unknown = {}) => JSON.stringify({ tool_name, tool_input });
  for (const stdin of [
    mcp('mcp__supabase-prod-readonly__execute_sql', { query: 'select 1' }),
    mcp('mcp__db__list_tables'),
    mcp('mcp__claude_ai_Supabase__execute_sql', { project_id: production }),
    mcp(`${VERCEL}get_runtime_errors`, scope),
    'not json',
    '{}',
    '[]',
  ]) {
    const refused = call(stdin);
    expect(refused.exitCode, refused.output).toBe(2);
    expect(refused.output).toContain('Refused:');
  }
  for (const stdin of [
    mcp('mcp__supabase__execute_sql', { query: 'select 1' }),
    mcp(`${VERCEL}list_deployments`, scope),
  ]) {
    const allowed = call(stdin);
    expect(allowed.exitCode, allowed.output).toBe(0);
  }
});

function stagingHook() {
  const bin = temporaryDirectory('staging-gh-');
  // A Deploy staging check run that no job of its run backs, and an annotation added to the real job's
  // check run, as another workflow's token could write them.
  const injected = { ...DEPLOY, annotations: ['dpl_injected'] };
  const appended = RUNS.map((run, index) =>
    index === 1 ? { ...run, annotations: [...run.annotations, 'dpl_appended'] } : run,
  );
  const others = Array.from({ length: 20 - appended.length - 1 }, () => ({ ...DEPLOY, annotations: [] }));
  const { nodes } = stagingAnswer([...appended, injected, ...others]).data;
  const pushes = Array.from({ length: 100 }, (_, index) => ({
    databaseId: 300 + index,
    event: 'push',
    checkSuite: { branch: { name: 'main' }, checkRuns: { nodes: [] } },
  }));
  const history = [...pushes, ...nodes];
  const node = {
    resourcePath: '/werk-flow/werkflow-app/actions/workflows/staging.yml',
    runs: { nodes: history.slice(0, 20) },
  };
  writeFileSync(join(bin, 'unfiltered.json'), JSON.stringify({ data: { node } }));
  const writePage = (total_count: number, page: typeof nodes, change: object = {}) => {
    const workflow_runs = page.map(({ id }) => ({ ...dispatchRow(id), ...change }));
    writeFileSync(join(bin, 'runs.json'), JSON.stringify({ total_count, workflow_runs }));
    writeFileSync(join(bin, 'answer.json'), JSON.stringify({ data: { nodes: page } }));
  };
  writePage(25, nodes);
  writeFileSync(join(bin, 'jobs.json'), JSON.stringify(JOBS));
  writeFileSync(join(bin, 'job.log'), LOG);
  // The job's scripts as read at its commit: main's own.
  const scripts = STAGING_SCRIPT_MARKS.map(({ path }) => readFileSync(join(repositoryRoot, path), 'utf8'));
  const writeScripts = (texts: string[]) =>
    texts.forEach((text, index) => writeFileSync(join(bin, `script-${index}`), text));
  writeScripts(scripts);
  // The old workflow query sees only pushes. GitHub filters the REST list before taking a page.
  writeFileSync(
    join(bin, 'gh'),
    [
      '#!/bin/sh',
      'case "$1 $2" in',
      '  "api repos/werk-flow/werkflow-app/actions/workflows/staging.yml") echo W_staging ;;',
      '  "api repos/werk-flow/werkflow-app/actions/workflows/staging.yml/runs?event=workflow_dispatch&branch=main&per_page=20")',
      `    cat "${join(bin, 'runs.json')}" ;;`,
      '  "api graphql") case "$*" in',
      `    *"id=W_staging") cat "${join(bin, 'unfiltered.json')}" ;;`,
      `    *"ids[]=WFR_101"|*"${nodes.map(({ id }) => `ids[]=${id}`).join(' -f ')}") cat "${join(bin, 'answer.json')}" ;;`,
      '    *) exit 3 ;;',
      '  esac ;;',
      `  "api repos/werk-flow/werkflow-app/actions/runs/"*) cat "${join(bin, 'jobs.json')}" ;;`,
      `  "api repos/werk-flow/werkflow-app/actions/jobs/"*) cat "${join(bin, 'job.log')}" ;;`,
      '  "api -H") case "$4" in',
      `    *vercel-api.sh*) cat "${join(bin, 'script-0')}" ;;`,
      `    *staging-deploy.sh*) cat "${join(bin, 'script-1')}" ;;`,
      '    *) exit 3 ;;',
      '  esac ;;',
      '  *) exit 3 ;;',
      'esac',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
  const script = resolve(repositoryRoot, '.claude/hooks/refuse-production-mcp.ts');
  const call = (idOrUrl: string, env: Record<string, string> = {}) => {
    const result = Bun.spawnSync({
      cmd: [process.execPath, script],
      stdin: Buffer.from(
        JSON.stringify({ tool_name: `${VERCEL}list_deployment_events`, tool_input: { idOrUrl, builds: 1 } }),
      ),
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}`, ...env },
    });
    return { exitCode: result.exitCode, output: `${result.stdout.toString()}${result.stderr.toString()}` };
  };
  return { bin, call, scripts, writeScripts, writePage, nodes };
}

test("the hook reads staging's deployments from GitHub and refuses a production deployment's build log", () => {
  const { bin, call, scripts, writeScripts, writePage, nodes } = stagingHook();
  for (const id of ['dpl_production', 'dpl_injected', 'dpl_appended']) {
    const refused = call(id);
    expect(refused.exitCode, refused.output).toBe(2);
    expect(refused.output).toContain(`${id} is no staging build`);
  }
  // A job of an older commit, or a rerun of one, ran scripts that let Vercel's text print any line.
  for (const [index, { mark }] of STAGING_SCRIPT_MARKS.entries()) {
    writeScripts(scripts.map((text, at) => (at === index ? text.replace(mark, '') : text)));
    const older = call('dpl_red');
    expect(older.exitCode, older.output).toBe(2);
    expect(older.output).toContain('dpl_red is no staging build');
  }
  writeScripts(scripts);
  for (const change of [
    { path: '.github/workflows/ci.yml' },
    { event: 'push' },
    { head_branch: 'feature' },
    { node_id: null },
  ]) {
    writePage(nodes.length, nodes, change);
    const refused = call('dpl_red');
    expect(refused.exitCode, refused.output).toBe(2);
    expect(refused.output).toContain("could not read staging's deployments");
  }
  writePage(nodes.length, nodes);
  writeFileSync(join(bin, 'jobs.json'), '{"message":"Bad credentials"}');
  const unconfirmed = call('dpl_red');
  expect(unconfirmed.exitCode, unconfirmed.output).toBe(2);
  expect(unconfirmed.output).toContain("could not read staging's deployments");
  writeFileSync(join(bin, 'answer.json'), '{"errors":[{"message":"rate limited"}]}');
  const unreadable = call('dpl_red');
  expect(unreadable.exitCode, unreadable.output).toBe(2);
  expect(unreadable.output).toContain("could not read staging's deployments");
  // A gh that hangs and ignores SIGTERM: the hook gives up within its lookup bound and refuses, long
  // before the agent's hook timeout would let the call through.
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\ntrap "" TERM\nexec sleep 60\n', { mode: 0o755 });
  const stalled = call('dpl_red', { WERKFLOW_STAGING_LOOKUP_MS: '200' });
  expect(stalled.exitCode, stalled.output).toBe(2);
  expect(stalled.output).toContain("could not read staging's deployments");
});

test('Claude Code blocks the MCP call when the MCP guard fails or outlives its timeout', () => {
  const settings = z
    .object({
      hooks: z.object({
        PreToolUse: z.array(
          z.object({
            hooks: z.array(
              z.object({ command: z.string(), timeout: z.number(), onFailure: z.string().optional() }),
            ),
          }),
        ),
      }),
    })
    .parse(JSON.parse(readFileSync(join(repositoryRoot, '.claude/settings.json'), 'utf8')));
  const guard = settings.hooks.PreToolUse.flatMap((entry) => entry.hooks).find((hook) =>
    hook.command.includes('refuse-production-mcp.ts'),
  );
  expect(guard?.onFailure).toBe('block');
  // The hook's GitHub lookup ends within 8 seconds (refuse-production-mcp.ts).
  expect(guard?.timeout).toBeGreaterThan(8);
});

const hookFileSchema = z.object({
  hooks: z.object({
    PreToolUse: z.array(z.object({ hooks: z.array(z.object({ command: z.string() })) })),
  }),
});

const MCP_GUARD = 'refuse-production-mcp.ts';

/** The command an agent's hook file registers for the MCP guard. */
function registeredGuard(file: string): string {
  const { hooks } = hookFileSchema.parse(JSON.parse(readFileSync(resolve(repositoryRoot, file), 'utf8')));
  const command = hooks.PreToolUse.flatMap((entry) => entry.hooks)
    .map((hook) => hook.command)
    .find((text) => text.includes(MCP_GUARD));
  if (!command) throw new Error(`${file} registers no ${MCP_GUARD}.`);
  return command;
}

const REFUSED_CALL = { tool_name: 'mcp__supabase-prod-readonly__list_tables', tool_input: {} };

function runGuard(command: string, options: { cwd: string; path?: string }) {
  const result = Bun.spawnSync({
    cmd: ['/bin/sh', '-c', command],
    cwd: options.cwd,
    stdin: Buffer.from(JSON.stringify(REFUSED_CALL)),
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, CLAUDE_PROJECT_DIR: repositoryRoot, PATH: options.path ?? process.env.PATH ?? '' },
  });
  return { exitCode: result.exitCode, stderr: result.stderr.toString() };
}

// Codex runs a command hook in the session's working directory. The registered command must
// find the script from a subfolder.
test('the Codex hook command refuses a PROD call from a subfolder of the repository', () => {
  const mcp = runGuard(registeredGuard('.codex/hooks.json'), {
    cwd: resolve(repositoryRoot, 'lib/security'),
  });
  expect(mcp.exitCode, mcp.stderr).toBe(2);
  expect(mcp.stderr).toContain('production server by its name');
});

// Both agents block only on exit 2; any other failure of the guard would let the call through.
test('both registered hook commands refuse when the guard itself fails', () => {
  const bin = temporaryDirectory('broken-bun-');
  writeFileSync(join(bin, 'bun'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  for (const file of ['.claude/settings.json', '.codex/hooks.json']) {
    const result = runGuard(registeredGuard(file), {
      cwd: repositoryRoot,
      path: `${bin}:${process.env.PATH ?? ''}`,
    });
    expect(result.exitCode, file).toBe(2);
    expect(result.stderr, file).toContain('the MCP guard failed with exit 1');
  }
});

test("the hook lets the DEV wrapper's Claude Code and Codex configurations through, and refuses them on PROD", () => {
  const refs = supabaseProjectRefs(repositoryRoot);
  if (!refs) throw new Error('The environments doc names no Supabase refs.');
  const script = resolve(repositoryRoot, '.claude/hooks/refuse-production-mcp.ts');
  const wrapper = join(repositoryRoot, 'scripts/mcp/supabase-dev.ts');
  // The forms of docs/technical/machine-setup.md, step 4: one Claude Code server, one Codex server.
  const verdict = (ref: string, tool: 'claude' | 'codex') => {
    const home = temporaryDirectory('mcp-wrapper-');
    mkdirSync(join(home, 'project'));
    if (tool === 'claude')
      writeFileSync(
        join(home, '.claude.json'),
        JSON.stringify({
          mcpServers: {
            supabase: { type: 'stdio', command: 'bun', args: [wrapper, `--project-ref=${ref}`], env: {} },
          },
        }),
      );
    else
      writeFileSync(
        join(home, 'config.toml'),
        `[mcp_servers.supabase]\ncommand = "bun"\nargs = [${JSON.stringify(wrapper)}, "--project-ref=${ref}"]\n`,
      );
    const result = Bun.spawnSync({
      cmd: [process.execPath, script],
      stdin: Buffer.from(JSON.stringify({ tool_name: 'mcp__supabase__list_tables', tool_input: {} })),
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        ...process.env,
        CLAUDE_CONFIG_DIR: home,
        CODEX_HOME: home,
        CLAUDE_PROJECT_DIR: join(home, 'project'),
      },
    });
    return result.exitCode;
  };
  for (const tool of ['claude', 'codex'] as const) {
    expect(verdict(refs.dev, tool), tool).toBe(0);
    expect(verdict(refs.production, tool), tool).toBe(2);
  }
});

test('the checked-in Claude Code and Codex configurations start only the DEV wrapper, and the hook lets them through', () => {
  const refs = supabaseProjectRefs(repositoryRoot);
  if (!refs) throw new Error('The environments doc names no Supabase refs.');
  // docs/technical/machine-setup.md, step 4: each checkout starts its own wrapper on DEV's ref, so a
  // project outside this repository gets no server and a stale root checkout stalls no worktree.
  const expected = { command: 'bun', args: ['scripts/mcp/supabase-dev.ts', `--project-ref=${refs.dev}`] };
  const claude: unknown = JSON.parse(readFileSync(join(repositoryRoot, '.mcp.json'), 'utf8'));
  const codex: unknown = Bun.TOML.parse(readFileSync(join(repositoryRoot, '.codex/config.toml'), 'utf8'));
  expect(claude).toEqual({ mcpServers: { supabase: expected } });
  expect(codex).toEqual({ mcp_servers: { supabase: expected } });
  const settings: unknown = JSON.parse(readFileSync(join(repositoryRoot, '.claude/settings.json'), 'utf8'));
  expect(settings).toMatchObject({ enabledMcpjsonServers: ['supabase'] });

  const home = temporaryDirectory('mcp-checked-in-');
  const result = Bun.spawnSync({
    cmd: [process.execPath, resolve(repositoryRoot, '.claude/hooks/refuse-production-mcp.ts')],
    stdin: Buffer.from(JSON.stringify({ tool_name: 'mcp__supabase__list_tables', tool_input: {} })),
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, CLAUDE_CONFIG_DIR: home, CODEX_HOME: home, CLAUDE_PROJECT_DIR: repositoryRoot },
  });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
});

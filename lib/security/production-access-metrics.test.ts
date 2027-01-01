// Rule test: a Vercel metrics query over production returns counts by codes and ids, never by a path, a
// request or a client.
import { expect, test } from 'bun:test';

import { productionMcpRefusal } from './production-access';

const VERCEL = 'mcp__claude_ai_Vercel__';
const refusal = (tool_name: string, tool_input: unknown) =>
  productionMcpRefusal(
    { tool_name, tool_input },
    { productionRef: 'prodprodprodprodprod', servers: new Map(), env: {} },
  );

// The allowed dimensions in both spellings Vercel accepts: camelCase (/metrics/v1 and the current MCP
// tool) and snake_case (the /v2/observability API behind the deprecated one).
const SAFE = ['route', 'httpStatus', 'errorCode', 'deploymentId', 'serverActionName'];
const SAFE_SNAKE = ['route', 'http_status', 'error_code', 'deployment_id', 'server_action_name'];

test("the current metrics tool is held to the same dimensions, in each metric's own fields too", () => {
  const query = (body: Record<string, unknown>) =>
    refusal(`${VERCEL}query_observability_metrics`, { teamId: 'team_a', requestBody: body });
  const count = { metric: 'vercel.request.count', aggregation: 'count' };
  const unique = { metric: 'vercel.request.count', aggregation: 'unique' };
  for (const body of [
    { metrics: { n: count }, groupBy: ['requestPath'] },
    { metrics: { n: count }, filter: 'requestPath:/kunden' },
    { metrics: { n: count, m: { ...count, filter: 'clientIp:"192.0.2.1"' } } },
    { metrics: { n: { ...unique, dimensions: ['route', 'clientIp'] } } },
    { metrics: { n: 'vercel.request.count' } },
    { metrics: [{ ...unique, dimensions: ['clientIp'] }] },
  ])
    expect(query(body), JSON.stringify(body)).toContain('Refused:');
  for (const body of [
    { metrics: { n: count }, groupBy: SAFE, filter: 'environment:production' },
    { metrics: { n: { ...count, filter: 'httpStatus >= 500' } } },
    { metrics: { n: { ...unique, dimensions: ['deploymentId'] } } },
  ])
    expect(query(body), JSON.stringify(body)).toBeUndefined();
});

test('page views, which break down and filter by request path, are refused', () => {
  for (const tool of ['aggregate_pageviews', 'count_pageviews'])
    expect(refusal(`${VERCEL}${tool}`, { projectId: 'prj_a' }), tool).toContain('by request path');
  expect(refusal('mcp__shop__count_pageviews', {})).toBeUndefined();
});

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

import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { listProductSources, parseProductSource, repositoryRoot } from './product-sources';
import { casesWithoutReason } from './register-reasons';

// Tier 2 for freshness contract rule 5 (docs/technical/realtime-and-caching.md):
// a failed read keeps the last data and sets `isStale`, and the surface marks
// that data and makes its dependent actions inert (`StaleRegion`). A live view
// whose result never reads `isStale` shows data the app knows may be out of
// date as if it were current. Every `useLiveView(` call reads `isStale` of its
// view (`view.isStale`, a destructured `isStale`, or a wrapper hook that
// returns the view or its `isStale`), or its file is listed below with the
// reason the view has no dependent actions.

const NO_DEPENDENT_ACTIONS: Readonly<Record<string, string>> = {
  'components/auftraege/instructions/use-job-instruction-item-list.ts':
    "a bridge with no data that reads a colleague's step only while the user's own tick is saved: a failed read keeps the rows, the route refresh queued for the same event brings the step, and the server checks every action on a step",
  'components/clock-state-provider.tsx':
    'the clock owns its failure contract: a reported failure shows statusError and blocks taps, and every tap sends the expected session version, so the server refuses a transition from a stale state',
  'components/kalender/use-calendar-data.ts':
    'an invalidation bridge with no data for the parking contexts: the context reader owns its failure flag and the calendar renders its retry',
  'components/kalender/use-calendar-range-data.ts':
    'an invalidation bridge with no data: the range owner reports a failed window through its readiness state, and calendar-body.tsx makes the calendar inert while it is stale',
  'components/organization/pending-join-request.tsx':
    'a watcher that renders nothing: it only moves the requester on once the request is decided',
  'components/organization/organization-realtime-bridge.tsx':
    'an invalidation bridge with no data: it reloads the memberships, which own their failure state',
  'components/realtime/attention-count-provider.tsx':
    'sidebar badge counts that keep the last known value; every action behind a badge reads its own list',
  'hooks/use-active-jobs.ts':
    'an activity indicator on job rows; no action depends on it and the server checks every clock start',
};

/** Whether the value bound to `name` has its `isStale` read or is handed back whole from the function. */
function readsStaleOf(name: string, scope: ts.Node): boolean {
  let reads = false;
  function visit(node: ts.Node): void {
    if (reads) return;
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === name &&
      node.name.text === 'isStale'
    )
      reads = true;
    if (ts.isReturnStatement(node) && node.expression && ts.isIdentifier(node.expression))
      reads ||= node.expression.text === name;
    // A wrapper hook that returns `{ view, … }` hands the view to its caller.
    if (ts.isShorthandPropertyAssignment(node) && node.name.text === name && returnedObject(node.parent))
      reads = true;
    if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer &&
      ts.isIdentifier(node.initializer) &&
      node.initializer.text === name
    )
      reads ||= node.name.elements.some((element) => bindingName(element) === 'isStale');
    ts.forEachChild(node, visit);
  }
  visit(scope);
  return reads;
}

function returnedObject(node: ts.Node): boolean {
  return ts.isObjectLiteralExpression(node) && ts.isReturnStatement(node.parent);
}

function bindingName(element: ts.BindingElement): string | null {
  const key = element.propertyName ?? element.name;
  return ts.isIdentifier(key) ? key.text : null;
}

/** The function that contains the call, or the file when the call sits at the top level. */
function enclosingScope(node: ts.Node): ts.Node {
  let current = node.parent;
  while (!ts.isSourceFile(current) && !ts.isFunctionLike(current)) current = current.parent;
  return current;
}

/** Whether one `useLiveView(` call has its `isStale` read. */
function callReadsStale(call: ts.CallExpression): boolean {
  const parent = call.parent;
  if (ts.isReturnStatement(parent) || ts.isArrowFunction(parent)) return true;
  if (!ts.isVariableDeclaration(parent)) return false;
  if (ts.isObjectBindingPattern(parent.name))
    return parent.name.elements.some((element) => bindingName(element) === 'isStale');
  return ts.isIdentifier(parent.name) && readsStaleOf(parent.name.text, enclosingScope(call));
}

function liveViewCalls(node: ts.Node, found: ts.CallExpression[] = []): ts.CallExpression[] {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'useLiveView')
    found.push(node);
  ts.forEachChild(node, (child) => void liveViewCalls(child, found));
  return found;
}

function liveViewFiles(): Map<string, ts.CallExpression[]> {
  const files = new Map<string, ts.CallExpression[]>();
  for (const file of listProductSources(['app', 'components', 'hooks'])) {
    const text = readFileSync(resolve(repositoryRoot, file), 'utf8');
    if (!text.includes('useLiveView')) continue;
    const calls = liveViewCalls(parseProductSource(file, text));
    if (calls.length > 0) files.set(file, calls);
  }
  return files;
}

test('every live view marks its data when a read fails', () => {
  const findings = [...liveViewFiles()]
    .filter(([file]) => !(file in NO_DEPENDENT_ACTIONS))
    .flatMap(([file, calls]) =>
      calls
        .filter((call) => !callReadsStale(call))
        .map((call) => {
          const source = call.getSourceFile();
          return `${file}:${source.getLineAndCharacterOfPosition(call.getStart(source)).line + 1}`;
        }),
    );
  expect(
    findings,
    'A live view that ignores isStale shows last-known data as current after a failed read. Wrap the dependent content in StaleRegion (components/shared/stale-region.tsx), or list the file in NO_DEPENDENT_ACTIONS with the reason no action depends on it.',
  ).toEqual([]);
});

test('every NO_DEPENDENT_ACTIONS entry still names a live view that ignores isStale', () => {
  const files = liveViewFiles();
  const stale = Object.keys(NO_DEPENDENT_ACTIONS).filter((file) => {
    const calls = files.get(file);
    return calls === undefined || calls.every(callReadsStale);
  });
  expect(stale, 'Remove the entry: the file reads isStale now or no longer calls useLiveView.').toEqual([]);
  expect(casesWithoutReason(NO_DEPENDENT_ACTIONS)).toEqual([]);
});

// The first read has no last-known data: `data` stays undefined and `isStale` false, so `data ?? []` alone turns a
// failed first read into „nichts erfasst“. A function that falls back to an empty value also tells the two apart: it
// hands on or tests `view.data` itself, returns the view, or reads `view.error` of a reader that names an error for
// every failure. A view with a certain `initialData` starts from the server's read. A caller that ignores what it was
// handed is for its types and its tests to catch.

const EMPTY_UNTIL_READ: Readonly<Record<string, string>> = {
  'hooks/use-active-jobs.ts':
    'an activity indicator on job rows: without a read no row is marked, and no screen says that nobody works',
};

function isEmptyFallback(node: ts.Expression): boolean {
  if (ts.isArrayLiteralExpression(node)) return node.elements.length === 0;
  if (ts.isNewExpression(node)) return (node.arguments?.length ?? 0) === 0;
  return ts.isIdentifier(node) && /^(EMPTY|NO|NOTHING|ZERO)_/.test(node.text);
}

/** `name.data` or `name.data?.rows` */
function readsDataOf(node: ts.Expression, name: string): boolean {
  let current = node;
  while (ts.isPropertyAccessExpression(current)) {
    if (current.name.text === 'data' && current.expression.getText() === name) return true;
    current = current.expression;
  }
  return false;
}

function optionOf(call: ts.CallExpression, name: string): ts.ObjectLiteralElementLike | undefined {
  const [options] = call.arguments;
  if (!options || !ts.isObjectLiteralExpression(options)) return undefined;
  return options.properties.find((property) => property.name?.getText() === name);
}

/** `initialData` that no branch leaves undefined. */
function startsFromServerData(call: ts.CallExpression): boolean {
  const seed = optionOf(call, 'initialData');
  if (!seed) return false;
  const value = ts.isPropertyAssignment(seed) ? seed.initializer : undefined;
  return !(value && ts.isConditionalExpression(value) && /\bundefined$/.test(value.getText()));
}

/** The reader returns `{ ok: false }` without an error, so `view.error` stays null after that failure. */
function failsWithoutError(call: ts.CallExpression): boolean {
  const read = optionOf(call, 'read');
  return read !== undefined && /\{\s*ok: false,?\s*\}/.test(read.getText());
}

/** Whether a failed first read of this call is an empty value and nothing else. */
function firstFailureReadsAsEmpty(call: ts.CallExpression): boolean {
  const { parent } = call;
  if (!ts.isVariableDeclaration(parent) || !ts.isIdentifier(parent.name)) return false;
  if (startsFromServerData(call)) return false;
  const name = parent.name.text;
  let fallsBack = false;
  let tellsApart = false;
  function visit(node: ts.Node): void {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
      fallsBack ||= readsDataOf(node.left, name) && isEmptyFallback(node.right);
    if (ts.isPropertyAccessExpression(node) && node.expression.getText() === name) {
      const use = node.parent;
      const chained = ts.isPropertyAccessExpression(use);
      const defaulted =
        ts.isBinaryExpression(use) && use.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken;
      const dependency = ts.isArrayLiteralExpression(use);
      tellsApart ||= node.name.text === 'error' && !failsWithoutError(call);
      tellsApart ||= node.name.text === 'data' && !chained && !defaulted && !dependency;
    }
    if (ts.isIdentifier(node) && node.text === name)
      tellsApart ||=
        ts.isReturnStatement(node.parent) ||
        (ts.isShorthandPropertyAssignment(node.parent) && returnedObject(node.parent.parent));
    ts.forEachChild(node, visit);
  }
  visit(enclosingScope(call));
  return fallsBack && !tellsApart;
}

test('a failed first read of a live view is not an empty result', () => {
  const findings = [...liveViewFiles()].flatMap(([file, calls]) =>
    calls.filter(firstFailureReadsAsEmpty).map(() => file),
  );
  expect(
    Object.keys(EMPTY_UNTIL_READ).filter((file) => !findings.includes(file)),
    'Remove the entry: the file no longer drops its first failure.',
  ).toEqual([]);
  expect(
    findings.filter((file) => !(file in EMPTY_UNTIL_READ)),
    'Until a read succeeds, `view.data` is undefined, also after the first read failed. Pass that on beside the empty fallback, and show SectionError with `view.replace` while nothing was read and nothing loads.',
  ).toEqual([]);
});

test('the first-failure scan separates a dropped failure from one that is passed on', () => {
  const scan = (result: string, options = '', failure = '{ ok: false }') => {
    const source = parseProductSource(
      'components/probe.tsx',
      `function useEntries() {
        const view = useLiveView({ read: async () => (${failure})${options} });
        const entries = useMemo(() => view.data?.entries ?? [], [view.data]);
        return ${result};
      }`,
    );
    return liveViewCalls(source).filter(firstFailureReadsAsEmpty).length;
  };
  expect(scan('{ entries, loading: view.isLoading, stale: view.isStale }')).toBe(1);
  expect(scan('{ entries, recorded: view.data }')).toBe(0);
  expect(scan('{ entries, failed: !view.isLoading && view.data === undefined }')).toBe(0);
  expect(scan('{ entries, view }')).toBe(0);
  expect(scan('{ entries, error: view.error }')).toBe(1);
  expect(scan('{ entries, error: view.error }', '', '{ ok: false, error: result.error }')).toBe(0);
  expect(scan('{ entries }', ', initialData: server')).toBe(0);
  expect(scan('{ entries }', ', initialData: sameOrg ? server : undefined')).toBe(1);
});

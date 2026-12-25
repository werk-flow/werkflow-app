// Rule test: failed reads keep their failure, retry and open editor reachable.
import { expect, test } from 'bun:test';
import ts from 'typescript';
import { listProductSources, parseProductSource } from './product-sources';
import { clientReadVisibilityFindings } from './client-read-visibility';

// Tier 2 for "a read error is a failure the caller shows" (AGENTS.md "4. Code
// quality and maintainability"; docs/technical/code-quality.md). A reader that
// logs a failed Supabase read and continues with `[]`, `{}` or a missing row
// makes the screen say "nothing there": no assignees, no actor names, no
// origin request, a personnel document that looks unprotected.
//
// The scan covers every raw Supabase read under app/ and lib/: a `.from()`,
// `.rpc()`, `readInBatches`, `readAllRows` or `readCompleteRows` call that is
// awaited into `{ data, error }`, into a held result (`result.data`), or into
// an element of `await Promise.all([...])`. Writes (`insert`, `update`,
// `delete`, `upsert`, storage calls) and reads continued by `.then(require…)`
// are out of scope. A `loggedRead(...)` site is stricter: `loggedRead` has
// logged the error already, and a missing-row guard (`if (!row) return
// not_found`) would turn a failed read into „nicht gefunden“ or a skipped
// pre-check, so its error must become a failure (`load_failed` or the module's
// load-failure code) on its own.
//
// A read is a finding when its error is not turned into a failure (only
// logged, or not read at all) and
// - the error branch returns an empty value (`[]`, `{}`, `new Map()`, `0`,
//   `''`), or
// - the data is used without a refusing null check (`if (!data) return
//   failure`).
// An error counts as turned into a failure when a branch it guards throws,
// returns a non-empty value or calls something other than a logger, or when
// the error or the whole result is handed on.

const READ = /\.from\(|\.rpc\(|\breadInBatches\(|\breadAllRows\(|\breadCompleteRows\(/;
const NOT_A_READ = /\.(insert|update|delete|upsert|remove|upload)\(|\.then\(/;
const LOGGED_READ = /^\s*loggedRead\(/;
const LOG_CALL = /^(logError|logReadFailure|logReadErrors|console\.\w+)$/;

// Reviewed reads, keyed `file::function::binding`, with the reason a failure
// may continue. A pre-check read inside a write action returns the module's
// load-failure code instead; it has no entry here. A stale entry fails the test.
const ALLOWED_BEST_EFFORT: Readonly<Record<string, string>> = {
  'lib/documents/write-support.ts::getAvailableDisplayName::data':
    'Best effort: the suffix only avoids a duplicate display name; a duplicate is legal and visible.',
  'lib/documents/write-support.ts::getAvailableFolderName::data':
    'Best effort: the suffix only avoids a duplicate folder name; a duplicate is legal and visible.',
  'lib/time-tracking/open-session-orgs.ts::getOpenSessionOrgsForUserOnDay::orgs':
    'The open sessions themselves are read strictly; only their organization names fall back to „Unbekannte Organisation“.',
  'lib/time-tracking/canonical-clock-state.ts::readClockJobInfo::projectData':
    'Label of the running clock card: the job row fails closed; a failed project name shows the job without it.',
  'lib/time-tracking/canonical-clock-state.ts::readClockJobInfo::clientData':
    'Label of the running clock card: the job row fails closed; a failed customer name shows the job without it.',
  'lib/org/delete-action.ts::deleteOrganization::remainingMemberships':
    'Write action, after the committed delete: a failed read leaves no active organization, and the next request resolves one.',
  'lib/invites/send-invite.ts::createAndMailOrganizationInvite::inviterProfile':
    'Inviter name in the mail, read after the committed invite: a failure falls back to the generic sender name, and the invite still works.',
  'lib/settings/email-change-actions.ts::sendEmailChangeOtpEmail::profile':
    'First name for the greeting of the code mail, read after the code is stored: a failure sends the mail without the name, and the code still works.',
  'lib/time-accounts/actions.ts::prepareTimePeriod::calculationRow':
    'Read after the committed prepare only to open the period detail: a failure leaves the user on the revalidated period list, which shows the prepared month.',
};

type Accessor = { name: string; property: 'data' | 'error' | null; declaration: ts.Node };
type Read = {
  node: ts.Node;
  binding: string;
  query: string;
  logged: boolean;
  error: Accessor | null;
  data: Accessor | null;
};

function unwrap(node: ts.Expression): ts.Expression {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current)
  )
    current = current.expression;
  return current;
}

function isEmptyValue(node: ts.Expression | undefined): boolean {
  if (!node) return true;
  const value = unwrap(node);
  if (ts.isArrayLiteralExpression(value)) return value.elements.length === 0;
  if (ts.isObjectLiteralExpression(value)) {
    if (/success:\s*false|failed:\s*true|\berror\b/.test(value.getText())) return false;
    return value.properties.every(
      (property) => ts.isPropertyAssignment(property) && isEmptyValue(property.initializer),
    );
  }
  if (ts.isNewExpression(value))
    return /^(Map|Set)$/.test(value.expression.getText()) && (value.arguments?.length ?? 0) === 0;
  if (ts.isNumericLiteral(value)) return value.text === '0';
  if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) return value.text === '';
  return false;
}

function enclosingFunction(node: ts.Node): ts.Node {
  let current: ts.Node | undefined = node.parent;
  while (current && !ts.isFunctionLike(current) && !ts.isSourceFile(current)) current = current.parent;
  return current ?? node.getSourceFile();
}

function functionName(scope: ts.Node): string {
  if ((ts.isFunctionDeclaration(scope) || ts.isMethodDeclaration(scope)) && scope.name)
    return scope.name.getText();
  if (ts.isVariableDeclaration(scope.parent) && ts.isIdentifier(scope.parent.name))
    return scope.parent.name.text;
  return ts.isSourceFile(scope) ? '<module>' : '<anonymous>';
}

/** `name` itself, or `name.property` when the result is held whole; aliases (`const x = name.data`) are followed. */
function references(scope: ts.Node, accessor: Accessor): ts.Expression[] {
  const found: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === accessor.name && node !== accessor.declaration) {
      const parent = node.parent;
      const isName =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        (ts.isBindingElement(parent) && parent.propertyName === node);
      const use =
        isName || accessor.property === null
          ? isName
            ? null
            : node
          : ts.isPropertyAccessExpression(parent) &&
              parent.expression === node &&
              parent.name.text === accessor.property
            ? parent
            : null;
      if (use) {
        const alias = use.parent;
        if (ts.isVariableDeclaration(alias) && alias.initializer === use && ts.isIdentifier(alias.name))
          found.push(
            ...references(scope, { name: alias.name.text, property: null, declaration: alias.name }),
          );
        else found.push(use);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return found;
}

/** A held result used other than through `.data` / `.error` hands its error on. */
function holderHandedOn(scope: ts.Node, accessor: Accessor | null): boolean {
  if (!accessor || accessor.property === null) return false;
  let handed = false;
  const visit = (node: ts.Node): void => {
    if (handed) return;
    if (ts.isIdentifier(node) && node.text === accessor.name && node !== accessor.declaration) {
      const parent = node.parent;
      if (!ts.isPropertyAccessExpression(parent)) handed = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return handed;
}

function insideLogCall(node: ts.Node, stop: ts.Node): boolean {
  for (let current: ts.Node = node.parent; current !== stop; current = current.parent) {
    if (ts.isCallExpression(current) && LOG_CALL.test(current.expression.getText())) return true;
    if (ts.isStatement(current)) return false;
  }
  return false;
}

function isNegated(node: ts.Node): boolean {
  return ts.isPrefixUnaryExpression(node.parent) && node.parent.operator === ts.SyntaxKind.ExclamationToken;
}

/** The branch an `if` or a conditional expression takes when the tested value is truthy. */
function conditionBranch(reference: ts.Node, stop: ts.Node): ts.Node | null {
  for (let current: ts.Node = reference; current !== stop; current = current.parent) {
    const parent = current.parent;
    if (ts.isIfStatement(parent) && parent.expression === current) return parent.thenStatement;
    if (ts.isConditionalExpression(parent) && parent.condition === current) return parent.whenTrue;
    if (ts.isStatement(parent) || ts.isCallExpression(parent)) return null;
  }
  return null;
}

function surfacesFailure(branch: ts.Node): boolean {
  if (ts.isExpression(branch)) return !isEmptyValue(branch);
  let surfaces = false;
  const visit = (node: ts.Node): void => {
    if (surfaces || (ts.isFunctionLike(node) && node !== branch)) return;
    if (ts.isThrowStatement(node)) surfaces = true;
    else if (ts.isReturnStatement(node) && !isEmptyValue(node.expression)) surfaces = true;
    else if (
      ts.isExpressionStatement(node) &&
      ts.isCallExpression(node.expression) &&
      !LOG_CALL.test(node.expression.expression.getText())
    )
      surfaces = true;
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken)
      surfaces = true;
    ts.forEachChild(node, visit);
  };
  visit(branch);
  return surfaces;
}

function returnsEmpty(branch: ts.Node): boolean {
  if (ts.isExpression(branch)) return isEmptyValue(branch);
  let empty = false;
  const visit = (node: ts.Node): void => {
    if (empty || (ts.isFunctionLike(node) && node !== branch)) return;
    if (ts.isReturnStatement(node) && node.expression && isEmptyValue(node.expression)) empty = true;
    ts.forEachChild(node, visit);
  };
  visit(branch);
  return empty;
}

/** `if (!data) return failure` (also `!data?.length`, `data === null`, `|| …`) refuses a missing row. */
function isRefusingNullGuard(reference: ts.Node): boolean {
  let node: ts.Node = reference;
  let negated = false;
  for (;;) {
    const parent = node.parent;
    if (
      ts.isPropertyAccessExpression(parent) ||
      ts.isNonNullExpression(parent) ||
      ts.isParenthesizedExpression(parent)
    ) {
      node = parent;
    } else if (ts.isPrefixUnaryExpression(parent) && parent.operator === ts.SyntaxKind.ExclamationToken) {
      negated = !negated;
      node = parent;
    } else if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
      node = parent;
    } else if (
      ts.isBinaryExpression(parent) &&
      (parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken) &&
      /^(null|undefined|0)$/.test((parent.left === node ? parent.right : parent.left).getText())
    ) {
      negated = !negated;
      node = parent;
    } else break;
  }
  const statement = node.parent;
  return (
    negated &&
    ts.isIfStatement(statement) &&
    statement.expression === node &&
    surfacesFailure(statement.thenStatement)
  );
}

/** The read whose result this name or pattern takes. */
function readInto(name: ts.BindingName, node: ts.Node, query: string): Read[] {
  const logged = LOGGED_READ.test(query);
  if (!logged && (!READ.test(query) || NOT_A_READ.test(query))) return [];
  if (ts.isIdentifier(name)) {
    const held = (property: 'data' | 'error'): Accessor => ({ name: name.text, property, declaration: name });
    return [{ node, binding: name.text, query, logged, error: held('error'), data: held('data') }];
  }
  if (!ts.isObjectBindingPattern(name)) return [];
  let error: Accessor | null = null;
  let data: Accessor | null = null;
  for (const element of name.elements) {
    const key = (element.propertyName ?? element.name).getText();
    if (!ts.isIdentifier(element.name)) continue;
    const accessor = { name: element.name.text, property: null, declaration: element.name };
    if (key === 'error') error = accessor;
    if (key === 'data' || key === 'count') data = accessor;
  }
  return data ? [{ node, binding: data.name, query, logged, error, data }] : [];
}

function readsOf(declaration: ts.VariableDeclaration): Read[] {
  let initializer = declaration.initializer ? unwrap(declaration.initializer) : undefined;
  // `condition ? await read : { data: null }` reads on one branch.
  if (initializer && ts.isConditionalExpression(initializer)) {
    const awaited = [initializer.whenTrue, initializer.whenFalse].map(unwrap).find(ts.isAwaitExpression);
    if (awaited) initializer = awaited;
  }
  if (!initializer || !ts.isAwaitExpression(initializer)) return [];
  const awaited = unwrap(initializer.expression);
  if (
    ts.isArrayBindingPattern(declaration.name) &&
    ts.isCallExpression(awaited) &&
    awaited.expression.getText() === 'Promise.all' &&
    awaited.arguments[0] &&
    ts.isArrayLiteralExpression(awaited.arguments[0])
  ) {
    const { elements } = awaited.arguments[0];
    // A spread moves every result behind it, so from there on no name pairs with its read.
    const spread = elements.findIndex(ts.isSpreadElement);
    const queries = spread < 0 ? elements : elements.slice(0, spread);
    return declaration.name.elements.flatMap((element, index) => {
      const query = queries[index];
      return query && !ts.isOmittedExpression(element)
        ? readInto(element.name, element, query.getText())
        : [];
    });
  }
  return readInto(declaration.name, declaration, awaited.getText());
}

function findingsIn(file: string, text?: string): string[] {
  const source = parseProductSource(file, text);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node)) {
      for (const read of readsOf(node)) {
        const scope = enclosingFunction(read.node);
        const errorRefs = read.error ? references(scope, read.error) : [];
        const errorSurfaced = errorRefs.some((reference) => {
          if (insideLogCall(reference, scope)) return false;
          const branch = conditionBranch(reference, scope);
          if (!branch) return true;
          return !isNegated(reference) && surfacesFailure(branch);
        });
        if (errorSurfaced || holderHandedOn(scope, read.error)) continue;
        // `loggedRead` has logged the error already; a missing-row guard alone would call a failed read "not found".
        if (read.logged) {
          found.push(`${file}::${functionName(scope)}::${read.binding}`);
          continue;
        }
        const errorToEmpty = errorRefs.some((reference) => {
          const branch = conditionBranch(reference, scope);
          return branch !== null && !isNegated(reference) && returnsEmpty(branch);
        });
        // A data use under `!error` in the same condition runs after a successful read only.
        const guardedByNoError = (reference: ts.Node) => {
          let condition: ts.Node = reference;
          while (!ts.isStatement(condition.parent) && condition.parent !== scope)
            condition = condition.parent;
          return errorRefs.some(
            (errorRef) =>
              isNegated(errorRef) && errorRef.pos >= condition.pos && errorRef.end <= condition.end,
          );
        };
        const dataRefs = (read.data ? references(scope, read.data) : []).filter(
          (ref) => !guardedByNoError(ref),
        );
        const usedUnguarded = dataRefs.length > 0 && !dataRefs.some(isRefusingNullGuard);
        if (errorToEmpty || usedUnguarded) found.push(`${file}::${functionName(scope)}::${read.binding}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

test('the scan catches a planted loggedRead site that calls a failed read "not found"', () => {
  const access = `async function ensureJobAccess(context, jobId) {
  const { data: job } = await loggedRead('label', context.admin.from('jobs').select('id').eq('id', jobId).maybeSingle());
  if (!job) return { success: false, error: 'job_not_found' };
  return { success: true };
}`;
  expect(findingsIn('lib/planted.ts', access)).toEqual(['lib/planted.ts::ensureJobAccess::job']);
  const refused = access
    .replace('{ data: job }', '{ data: job, error }')
    .replace('  if (!job)', "  if (error) return { success: false, error: 'load_failed' };\n  if (!job)");
  expect(findingsIn('lib/planted.ts', refused)).toEqual([]);
});

test('a failed read is a failure the caller shows, never empty data', () => {
  const findings = listProductSources(['app', 'lib']).flatMap((file) => findingsIn(file));
  expect(
    findings.filter((key) => !(key in ALLOWED_BEST_EFFORT)),
    'Turn the read error into a failure (ActionResult or the module load-failure code) that the page shows with RegionLoadError/SectionError, or add the read to ALLOWED_BEST_EFFORT with the reason a failure may continue.',
  ).toEqual([]);
  expect(
    Object.keys(ALLOWED_BEST_EFFORT).filter((key) => !findings.includes(key)),
    'These allowlisted reads are no longer findings; remove them from ALLOWED_BEST_EFFORT.',
  ).toEqual([]);
});

// A failed read answers its own failure, never the absence of its row: „nicht gefunden“ on a lost
// connection sends the user looking for a record that exists. `if (error || !row) return not_found`
// passes the scan above, because its error does become a failure, so this scan judges which one.
// A finding is a branch taken on a read's error that answers an absence code or `notFound()`, or
// `null` for the failure and the missing row alike. A branch that lets the error choose the
// answer (`error.code === …`, a mapper that takes the error) passes.
const ABSENCE = /not_found|not_a_member|_missing$|not_exist|no_longer|_gone$/;

/** Existing breaches, keyed `file::function::binding`; shrink-only (docs/technical/testing.md). */
const FAILED_READS_ANSWERED_AS_ABSENCE: readonly string[] = [
  'lib/personnel/actions.ts::requireManagerAndRecord::data',
  'lib/planning/actions.ts::setPlanningOccurrenceStatus::occurrence',
  'lib/planning/actions.ts::updatePlanningCalendarEntry::occurrence',
  'lib/planning/edit-assignments.ts::resolveSelectedPlanningAssignments::records',
  'lib/planning/series-sources.ts::loadRescheduleSeries::series',
  'lib/planning/series-sources.ts::loadRescheduleVisit::selected',
  'lib/planning/series-sources.ts::loadSeriesExtensionSource::series',
  'lib/problem-reports/handout.ts::readCurrentState::data',
  'lib/requests/actions.ts::requireManagerAndRequest::data',
  'lib/time-accounts/payroll-export-server.ts::buildReservedPayrollExportPackage::exportRow',
  'lib/time-tracking/entry-write-actions.ts::deleteEntriesBatch::memberRows',
  'lib/time-tracking/settings-actions.ts::updateTimeTrackingSettings::organization',
  'lib/vacation/actions.ts::loadRequestWithTarget::membership',
  'lib/vacation/actions.ts::loadRequestWithTarget::record',
];

const within = (node: ts.Node, container: ts.Node): boolean =>
  node.pos >= container.pos && node.end <= container.end;

/** The branch answers this absence whatever the error says. */
function answersAbsence(branch: ts.Node, errorRefs: readonly ts.Node[]): boolean {
  const usesError = (node: ts.Node) => errorRefs.some((reference) => within(reference, node));
  const chosenByError = (answer: ts.Node): boolean => {
    for (let current = answer; current !== branch; current = current.parent) {
      const parent = current.parent;
      const condition = ts.isConditionalExpression(parent)
        ? parent.condition
        : ts.isIfStatement(parent)
          ? parent.expression
          : null;
      // A tested code is no answer, and a tested error decides between answers.
      if (condition && (condition === current || usesError(condition))) return true;
      if (ts.isCallExpression(parent) && parent.arguments.some(usesError)) return true;
    }
    return false;
  };
  let answers = false;
  const visit = (node: ts.Node): void => {
    const absence =
      (ts.isStringLiteral(node) && ABSENCE.test(node.text)) ||
      (ts.isCallExpression(node) && node.expression.getText() === 'notFound');
    if (absence && !chosenByError(node)) answers = true;
    if (!answers) ts.forEachChild(node, visit);
  };
  visit(branch);
  return answers;
}

/** `error || !row` in one condition whose branch answers `null`: the caller cannot tell the two apart. */
function answersNullForBoth(branch: ts.Node, dataRefs: readonly ts.Node[]): boolean {
  const parent = branch.parent;
  const condition = ts.isConditionalExpression(parent)
    ? parent.condition
    : ts.isIfStatement(parent)
      ? parent.expression
      : null;
  if (!condition || !dataRefs.some((reference) => isNegated(reference) && within(reference, condition)))
    return false;
  const isNull = (node: ts.Node | undefined) => node?.kind === ts.SyntaxKind.NullKeyword;
  const statement = ts.isBlock(branch) ? branch.statements.at(-1) : branch;
  return (
    isNull(statement) || (!!statement && ts.isReturnStatement(statement) && isNull(statement.expression))
  );
}

function absenceFindingsIn(file: string, text?: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    for (const read of ts.isVariableDeclaration(node) ? readsOf(node) : []) {
      const scope = enclosingFunction(read.node);
      const errorRefs = read.error ? references(scope, read.error) : [];
      const dataRefs = read.data ? references(scope, read.data) : [];
      const mistaken = errorRefs.some((reference) => {
        const branch =
          isNegated(reference) || insideLogCall(reference, scope) ? null : conditionBranch(reference, scope);
        // `error.code === …` tests which failure it is.
        if (!branch || ts.isPropertyAccessExpression(reference.parent)) return false;
        return answersAbsence(branch, errorRefs) || answersNullForBoth(branch, dataRefs);
      });
      if (mistaken) found.push(`${file}::${functionName(scope)}::${read.binding}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(parseProductSource(file, text));
  return found;
}

test('the scan catches a planted failed read that answers "not found"', () => {
  const plant = (branch: string) =>
    absenceFindingsIn(
      'lib/planted.ts',
      `async function loadJob(admin, id) {
  const { data: job, error } = await admin.from('jobs').select('id').eq('id', id).maybeSingle();
  ${branch}
  return { success: true, job };
}`,
    );
  const caught = ['lib/planted.ts::loadJob::job'];
  for (const breach of [
    "if (error || !job) return { success: false, error: 'job_not_found' };",
    "if (error) { logError('label', error); return { success: false, error: 'job_not_found' }; }",
    'if (error || !job) notFound();',
    'if (error || !job) return null;',
  ])
    expect(plant(breach), breach).toEqual(caught);
  for (const correct of [
    "if (error) return { success: false, error: 'load_failed' };\n  if (!job) return { success: false, error: 'job_not_found' };",
    "if (error) return { success: false, error: error.code === 'PGRST116' ? 'job_not_found' : 'load_failed' };",
    "if (error) return { success: false, error: mapError(error, ['job_not_found']) };",
    'if (error) return null;',
  ])
    expect(plant(correct), correct).toEqual([]);
  expect(
    absenceFindingsIn(
      'lib/planted.ts',
      `async function loadJob(admin, id) {
  const [{ data: job, error }] = await Promise.all([admin.from('jobs').select('id').eq('id', id).single()]);
  if (error || !job) return { success: false, error: 'job_not_found' };
  return { success: true, job };
}`,
    ),
    'a read taken apart inside Promise.all',
  ).toEqual(caught);
  expect(
    absenceFindingsIn(
      'lib/planted.ts',
      `async function loadJob(admin, id) {
  const [access, { data: crew, error }, job] = await Promise.all([...checks(id), admin.from('jobs').select('id')]);
  if (error || !crew) return { success: false, error: 'crew_not_found' };
  return { success: true, access, job };
}`,
    ),
    'a result beside a spread, which moves the reads behind it',
  ).toEqual([]);
});

test('a failed read never answers that its row is missing', () => {
  const findings = listProductSources(['app', 'lib']).flatMap((file) => absenceFindingsIn(file));
  expect(
    findings.filter((key) => !FAILED_READS_ANSWERED_AS_ABSENCE.includes(key)),
    'Answer the read error with load_failed (or the module load-failure code) before the missing-row guard (docs/technical/code-quality.md, "Show every failure").',
  ).toEqual([]);
  expect(
    FAILED_READS_ANSWERED_AS_ABSENCE.filter((key) => !findings.includes(key)),
    'Remove repaired entries from FAILED_READS_ANSWERED_AS_ABSENCE.',
  ).toEqual([]);
});

// A `head: true` request gets its answer without a body. The database client then reports a 404 as
// "no error, no count" and any other failure without its code, so an outage reads as „there are none“.
// A count reads one row beside it (`{ count: 'exact' }` with `.limit(1)`) and refuses a missing count.

/** Existing breaches, keyed `file::function`; shrink-only (docs/technical/testing.md). */
const BODYLESS_READS: Readonly<Record<string, string>> = {
  'lib/auth/actions.ts::deleteAccount':
    'It refuses a missing count, so only the logged code is lost; werk-flow/werkflow-planning#347 rewrites this action.',
};

/** Reads (`.select(columns, options)`, `.rpc(name, args, options)`) whose options set `head` to anything but `false`. */
function bodylessReadsIn(file: string, text?: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const argument = method === 'select' ? node.arguments[1] : method === 'rpc' ? node.arguments[2] : null;
      const options = argument && unwrap(argument);
      const head =
        options && ts.isObjectLiteralExpression(options)
          ? options.properties.find((property) => property.name?.getText() === 'head')
          : undefined;
      const off =
        head && ts.isPropertyAssignment(head) && head.initializer.kind === ts.SyntaxKind.FalseKeyword;
      if (head && !off) found.push(`${file}::${functionName(enclosingFunction(node))}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(parseProductSource(file, text));
  return found;
}

test('the scan catches a planted read without a body', () => {
  const plant = (options: string) =>
    bodylessReadsIn(
      'lib/planted.ts',
      `async function countJobs(admin, head) { return admin.from('jobs').select('id', ${options}).limit(1); }`,
    );
  for (const breach of ["{ count: 'exact', head: true }", '{ head: true }', "{ count: 'exact', head }"])
    expect(plant(breach), breach).toEqual(['lib/planted.ts::countJobs']);
  expect(
    bodylessReadsIn(
      'lib/planted.ts',
      "async function countJobs(admin) { return admin.rpc('list_jobs', {}, { count: 'exact', head: true }); }",
    ),
  ).toEqual(['lib/planted.ts::countJobs']);
  for (const correct of ["{ count: 'exact' }", "{ count: 'exact', head: false }"])
    expect(plant(correct), correct).toEqual([]);
});

test('no read asks for an answer without a body', () => {
  const findings = listProductSources().flatMap((file) => bodylessReadsIn(file));
  expect(
    findings.filter((key) => !(key in BODYLESS_READS)),
    'Read one row instead of `head: true` (`.limit(1)`, with `{ count: \'exact\' }` for a number) and refuse a missing count (docs/technical/code-quality.md, "Show every failure").',
  ).toEqual([]);
  expect(
    Object.keys(BODYLESS_READS).filter((key) => !findings.includes(key)),
    'Remove repaired entries from BODYLESS_READS.',
  ).toEqual([]);
});

const EXISTING_CLIENT_VISIBILITY_BREACHES: Readonly<Record<string, string>> = {
  'components/auftraege/project-detail/work-lead-section.tsx::WorkLeadSection::panel: failed refresh unmounts WorkLeadDialog':
    'The work-lead editor needs an opening snapshot plus a rendered contract for panel/member failures and write settlement. Tracked in docs/technical/enforcement-ladder-backlog.md.',
};

test('a failed client refresh keeps the region retry and open dialogs mounted', () => {
  const findings = listProductSources(['app', 'components', 'hooks']).flatMap((file) =>
    clientReadVisibilityFindings(file),
  );
  expect(
    findings.filter((finding) => !(finding in EXISTING_CLIENT_VISIBILITY_BREACHES)),
    'Keep RegionLoadError/SectionError and its retry reachable after a failed read, with or without last data. Keep an open dialog mounted from its opening snapshot instead of gating it on refreshed data (docs/technical/code-quality.md, "Show every failure").',
  ).toEqual([]);
  expect(
    Object.keys(EXISTING_CLIENT_VISIBILITY_BREACHES).filter((key) => !findings.includes(key)),
    'Remove repaired entries from EXISTING_CLIENT_VISIBILITY_BREACHES.',
  ).toEqual([]);
});

test('a nullable refreshed prop cannot decide the open dialog lifetime', () => {
  // Reduced from the pre-fix customer payment-terms section. The error renders,
  // but the same nullable prop also unmounts the editor and drops typed values.
  const before = `function ClientPaymentTermsSection({ terms }) {
    const [open, setOpen] = useState(false);
    return <section>
      {terms ? <p>{terms.own}</p> : <RegionLoadError>Lesen fehlgeschlagen.</RegionLoadError>}
      {open && terms && <PaymentTermsDialog terms={terms} onClose={() => setOpen(false)} />}
    </section>;
  }`;
  expect(clientReadVisibilityFindings('components/probe.tsx', before)).toEqual([
    'components/probe.tsx::ClientPaymentTermsSection::terms: failed refresh unmounts PaymentTermsDialog',
  ]);
  const after = before
    .replace('[open, setOpen] = useState(false)', '[openedWith, setOpenedWith] = useState(null)')
    .replace('open && terms &&', 'openedWith &&')
    .replace('terms={terms}', 'terms={terms ?? openedWith}')
    .replace('setOpen(false)', 'setOpenedWith(null)');
  expect(clientReadVisibilityFindings('components/probe.tsx', after)).toEqual([]);
  for (const errorReturn of [
    'if (!terms) return <RegionLoadError>Lesen fehlgeschlagen.</RegionLoadError>;',
    'if (!terms) { return <RegionLoadError>Lesen fehlgeschlagen.</RegionLoadError>; }',
  ]) {
    const early = `function ClientPaymentTermsSection({ terms }) {
      const [open] = useState(false);
      ${errorReturn}
      return open && <PaymentTermsDialog terms={terms} />;
    }`;
    expect(clientReadVisibilityFindings('components/probe.tsx', early)).toEqual([
      'components/probe.tsx::ClientPaymentTermsSection::terms: failed refresh unmounts PaymentTermsDialog',
    ]);
  }
  expect(
    clientReadVisibilityFindings(
      'app/probe.tsx',
      `async function DialogData() {
    const options = await readOptions();
    if (!options.success) return <RegionLoadError>Lesen fehlgeschlagen.</RegionLoadError>;
    return <CreateRequestDialog options={options.items} />;
  }`,
    ),
  ).toEqual([]);
});

test('client read failures stay reachable on first failure, refresh and retry', () => {
  const base = `function Options() {
    const read = useClientRead({ read: load, deps: [] });
    const data = read.data;
    PLACEHOLDER
    return <>{read.failure && <SectionError failure={read.failure} />}</>;
  }`;
  const scan = (source: string) => clientReadVisibilityFindings('components/probe.tsx', source);
  expect(scan(base.replace('PLACEHOLDER', ''))).toEqual([]);
  expect(scan(base.replace('PLACEHOLDER', 'if (!data) return null;'))).toEqual([
    'components/probe.tsx::Options::read.data: failure/retry hidden without last data',
    'components/probe.tsx::Options::read.data: failure/retry hidden without last data during retry',
  ]);
  expect(scan(base.replace('PLACEHOLDER', 'if (data) return <Rows data={data} />;'))).toEqual([
    'components/probe.tsx::Options::read.data: failure/retry hidden with last data',
    'components/probe.tsx::Options::read.data: failure/retry hidden with last data during retry',
  ]);
  expect(
    scan(base.replace('PLACEHOLDER', '').replace('read.failure &&', 'data && read.failure &&')),
  ).toHaveLength(2);
  expect(
    scan(base.replace('PLACEHOLDER', '').replace('read.failure &&', '!data && read.failure &&')),
  ).toHaveLength(2);
  expect(scan(base.replace('PLACEHOLDER', 'if (!data && !read.failure) return <Skeleton />;'))).toEqual([]);
  expect(
    scan(base.replace('PLACEHOLDER', 'if (read.loading && !read.failure) return <Skeleton />;')),
  ).toEqual([]);
  expect(scan(base.replace('PLACEHOLDER', 'if (read.loading) return <Skeleton />;'))).toEqual([
    'components/probe.tsx::Options::read.data: failure/retry hidden without last data during retry',
    'components/probe.tsx::Options::read.data: failure/retry hidden with last data during retry',
  ]);
  expect(scan(base.replace('PLACEHOLDER', 'if (!data && read.loading) return <Skeleton />;'))).toEqual([
    'components/probe.tsx::Options::read.data: failure/retry hidden without last data during retry',
  ]);
});

test('destructured reads and a second region cannot conceal a hidden retry', () => {
  const source = `function Options() {
    const { data: rows, failure: failed, loading: pending } = useClientRead({ read: load });
    return <>
      <SectionError failure={other.failure} />
      {rows && failed && <SectionError failure={failed} />}
    </>;
  }`;
  expect(clientReadVisibilityFindings('components/probe.tsx', source)).toEqual([
    'components/probe.tsx::Options::rows: failure/retry hidden without last data',
    'components/probe.tsx::Options::rows: failure/retry hidden without last data during retry',
  ]);
  expect(
    clientReadVisibilityFindings('components/probe.tsx', source.replace('rows && failed', 'failed')),
  ).toEqual([]);
});

test('removing the last error element cannot hide an explicit failed-read branch', () => {
  const source = `function Qualifications() {
    const planned = useClientRead({ read: load });
    if (planned.failure) { return null; }
    return <Rows data={planned.data} />;
  }`;
  expect(clientReadVisibilityFindings('components/probe.tsx', source)).toEqual([
    'components/probe.tsx::Qualifications::planned.data: failure branch renders nothing',
  ]);
  expect(
    clientReadVisibilityFindings(
      'components/probe.tsx',
      source.replace('return null;', 'return <SectionError failure={planned.failure} />;'),
    ),
  ).toEqual([]);
  expect(
    clientReadVisibilityFindings(
      'components/probe.tsx',
      source.replace('if (planned.failure)', 'if (!planned.failure)'),
    ),
  ).toEqual([]);
});

test('retrying a read keeps an open editor mounted beside its error', () => {
  const source = `function Editor() {
    const read = useClientRead({ read: load });
    const [open] = useState(false);
    return <>
      {read.failure && <SectionError failure={read.failure} />}
      {open && !read.loading && <EditDialog />}
    </>;
  }`;
  expect(clientReadVisibilityFindings('components/probe.tsx', source)).toEqual([
    'components/probe.tsx::Editor::read.data: failed refresh unmounts EditDialog',
  ]);
  expect(
    clientReadVisibilityFindings('components/probe.tsx', source.replace('open && !read.loading', 'open')),
  ).toEqual([]);
});

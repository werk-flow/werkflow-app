// check:changed scans {components,hooks,packages}/**/*.{ts,tsx}
import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import {
  moduleSpecifierOf,
  namedBindings,
  repositorySources,
  resolveModuleFile,
  type SourceHost,
} from './module-imports';
import { CALL_REASON_ROOTS, callReasons } from './call-reasons';
import { listProductSources, parseProductSource } from './product-sources';
import { stringValue, unwrap } from './query-chains';

// Tier 2 for "related writes are one transaction" (docs/technical/code-quality.md).
// A Server Action that writes in two statements leaves half its change behind
// when the second statement is refused, and a compensating write can fail too.
// Related writes belong in one database function, as create_job_with_assignments
// or review_time_entries do.
//
// The scan covers every exported function of a 'use server' module under app/
// and lib/. A write is an `.insert(`, `.update(`, `.upsert(` or `.delete(` on a
// `.from(...)` chain (storage excluded), also through a variable or a local
// function that holds the chain, or an `.rpc(name)` whose name is chosen at runtime or does not
// start with a read verb and is neither a named read (READ_RPC_NAMES) nor the
// attempt counter (UNRELATED_RPC_NAMES). Writes of functions declared in the
// same module count where they are called. A call to an imported function counts
// the writes that function performs on its most-writing path, through any number
// of further imports and re-exports by name (`writeCounts`); import cycles end.
// The count follows one execution path: the branches of an `if`, a `switch` or a
// `?:` are alternatives, a branch that returns ends the path, and a write inside
// a loop or an array callback counts twice. An action with two or more writes on
// one path is a finding, unless a `// separate-writes: <reason> — <why>` comment
// directly above it says why they stay apart (call-reasons.ts). Calls through an
// object, such as a namespace import or a default import, are out of reach.

const WRITE_METHODS = new Set(['insert', 'update', 'upsert', 'delete']);
const READ_RPC =
  /^(get|list|search|generate|read|count|is|has|can|find|load|select|resolve|check|preview|evaluate|calculate|compute)_/;
/** Stable SQL reads whose names start with no read verb. */
const READ_RPC_NAMES: ReadonlySet<string> = new Set(['leistung_prices_on_day']);
/**
 * The count of an attempt belongs to no change: it must stay when the change
 * is refused, or a refused guess would cost nothing. A new name here needs the
 * same property. `queue_storage_purge` lacks it: a file queued outside its
 * row's transaction can be lost or deleted (werk-flow/werkflow-app#2008).
 */
const UNRELATED_RPC_NAMES: ReadonlySet<string> = new Set(['consume_rate_limit']);
const REPEATING_CALLBACKS = /^(map|flatMap|forEach|filter|reduce)$/;

/** Why the writes of one action may stay separate. Each action's comment names its writes and the fact. */
const SEPARATE_WRITE_REASONS = {
  'outside-system':
    'a mail, a stored file, Stripe or Supabase Auth changes between the writes, and no transaction can hold it',
  independent: 'each write is complete without the others, and a refused one must not undo them',
  'earlier-change': 'the second write only completes a change that an earlier request left behind',
  'one-write-retried': 'a loop repeats one write that changed nothing when it was refused',
} as const;

type Scope = {
  local: Map<string, ts.FunctionLikeDeclaration>;
  calling: Set<string>;
  /** Imported functions that write, by local name, with their write count. */
  importedWriters: ReadonlyMap<string, number>;
};

/** The function a call names on an object, also as `(db.rpc)(…)` and `db['rpc'](…)`. */
function memberCall(call: ts.CallExpression): { method: string; receiver: ts.Expression } | undefined {
  const callee = unwrap(call.expression);
  if (ts.isPropertyAccessExpression(callee)) return { method: callee.name.text, receiver: callee.expression };
  if (!ts.isElementAccessExpression(callee)) return undefined;
  const method = stringValue(unwrap(callee.argumentExpression));
  return method === undefined ? undefined : { method, receiver: callee.expression };
}

/** Every value a local variable or arrow function of this name holds in the functions around `node` and in the module. */
function heldValues(node: ts.Node, name: string): ts.Expression[] {
  const values: ts.Expression[] = [];
  for (let scope: ts.Node | undefined = node; scope; scope = scope.parent) {
    if (!ts.isFunctionLike(scope) && !ts.isSourceFile(scope)) continue;
    const owner = scope;
    ts.forEachChild(owner, function visit(child) {
      // Another function's variable of the same name is another variable.
      if (ts.isFunctionLike(child) && !(child.pos <= node.pos && node.end <= child.end)) return;
      if (ts.isVariableDeclaration(child) && ts.isIdentifier(child.name) && child.name.text === name) {
        if (child.initializer) values.push(child.initializer);
      } else if (
        ts.isBinaryExpression(child) &&
        child.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(child.left) &&
        child.left.text === name
      )
        values.push(child.right);
      ts.forEachChild(child, visit);
    });
    if (values.length > 0) return values;
  }
  return values;
}

/** Whether the value is a query on a table, not yet awaited: a `.from(…)` chain, or a variable or local function that holds one. */
function isTableQuery(value: ts.Expression, depth = 0): boolean {
  const node = unwrap(value);
  if (depth > 4 || ts.isAwaitExpression(node.parent)) return false;
  if (ts.isIdentifier(node)) return heldValues(node, node.text).some((held) => isTableQuery(held, depth + 1));
  if (ts.isConditionalExpression(node))
    return isTableQuery(node.whenTrue, depth) || isTableQuery(node.whenFalse, depth);
  if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) return isTableQuery(node.body, depth + 1);
  if (!ts.isCallExpression(node)) return false;
  const member = memberCall(node);
  if (!member) return ts.isIdentifier(node.expression) && isTableQuery(node.expression, depth);
  return member.method === 'from'
    ? !/\.storage\b/.test(member.receiver.getText())
    : isTableQuery(member.receiver, depth);
}

function isDirectWrite(call: ts.CallExpression): boolean {
  const member = memberCall(call);
  if (!member) return false;
  if (WRITE_METHODS.has(member.method)) return isTableQuery(member.receiver);
  const name = stringValue(call.arguments[0] && unwrap(call.arguments[0]));
  if (member.method !== 'rpc') return false;
  // A name chosen at runtime may be a write.
  if (name === undefined) return true;
  return !READ_RPC.test(name) && !READ_RPC_NAMES.has(name) && !UNRELATED_RPC_NAMES.has(name);
}

function functionWrites(declaration: ts.FunctionLikeDeclaration, scope: Scope): number {
  if (!declaration.body) return 0;
  return ts.isBlock(declaration.body)
    ? pathWrites(declaration.body.statements, scope)
    : expressionWrites(declaration.body, scope);
}

function calledLocalWrites(call: ts.CallExpression, scope: Scope): number {
  if (!ts.isIdentifier(call.expression)) return 0;
  const name = call.expression.text;
  const imported = scope.importedWriters.get(name);
  if (imported !== undefined) return imported;
  const declaration = scope.local.get(name);
  if (!declaration || scope.calling.has(name)) return 0;
  scope.calling.add(name);
  const writes = functionWrites(declaration, scope);
  scope.calling.delete(name);
  return writes;
}

/** The most writes one evaluation of the node performs. */
function expressionWrites(node: ts.Node, scope: Scope): number {
  if (ts.isConditionalExpression(node)) {
    return (
      expressionWrites(node.condition, scope) +
      Math.max(expressionWrites(node.whenTrue, scope), expressionWrites(node.whenFalse, scope))
    );
  }
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return functionWrites(node, scope);
  let writes = 0;
  if (ts.isCallExpression(node)) {
    writes += (isDirectWrite(node) ? 1 : 0) + calledLocalWrites(node, scope);
    if (
      ts.isPropertyAccessExpression(node.expression) &&
      REPEATING_CALLBACKS.test(node.expression.name.text)
    ) {
      const repeated = node.arguments.reduce((sum, argument) => sum + expressionWrites(argument, scope), 0);
      return writes + expressionWrites(node.expression.expression, scope) + 2 * repeated;
    }
  }
  ts.forEachChild(node, (child) => {
    writes += expressionWrites(child, scope);
  });
  return writes;
}

function endsPath(statement: ts.Statement | undefined): boolean {
  if (!statement) return false;
  if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) return true;
  if (ts.isBlock(statement)) return statement.statements.some(endsPath);
  return (
    ts.isIfStatement(statement) && endsPath(statement.thenStatement) && endsPath(statement.elseStatement)
  );
}

function bodyOf(statement: ts.Statement | undefined): readonly ts.Statement[] {
  if (!statement) return [];
  return ts.isBlock(statement) ? statement.statements : [statement];
}

/** The most writes one execution path through the statements performs. */
function pathWrites(statements: readonly ts.Statement[], scope: Scope): number {
  let writes = 0;
  for (const [index, statement] of statements.entries()) {
    if (ts.isIfStatement(statement)) {
      const rest = pathWrites(statements.slice(index + 1), scope);
      const branch = (branchStatement: ts.Statement | undefined): number =>
        pathWrites(bodyOf(branchStatement), scope) + (endsPath(branchStatement) ? 0 : rest);
      return (
        writes +
        expressionWrites(statement.expression, scope) +
        Math.max(branch(statement.thenStatement), branch(statement.elseStatement))
      );
    }
    if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) {
      return writes + (statement.expression ? expressionWrites(statement.expression, scope) : 0);
    }
    if (ts.isBlock(statement)) writes += pathWrites(statement.statements, scope);
    else if (ts.isTryStatement(statement)) {
      const attempt = pathWrites(statement.tryBlock.statements, scope);
      const recovery = statement.catchClause ? pathWrites(statement.catchClause.block.statements, scope) : 0;
      const cleanup = statement.finallyBlock ? pathWrites(statement.finallyBlock.statements, scope) : 0;
      writes += Math.max(attempt, recovery) + cleanup;
    } else if (ts.isIterationStatement(statement, false)) {
      let repeated = pathWrites(bodyOf(statement.statement), scope);
      ts.forEachChild(statement, (child) => {
        if (child !== statement.statement) repeated += expressionWrites(child, scope);
      });
      writes += 2 * repeated;
    } else if (ts.isSwitchStatement(statement)) {
      const clauses = statement.caseBlock.clauses.map((clause) => pathWrites(clause.statements, scope));
      writes += expressionWrites(statement.expression, scope) + Math.max(0, ...clauses);
    } else writes += expressionWrites(statement, scope);
  }
  return writes;
}

function isUseServerModule(source: ts.SourceFile): boolean {
  const [first] = source.statements;
  return (
    first !== undefined &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === 'use server'
  );
}

function localFunctions(source: ts.SourceFile): Map<string, ts.FunctionLikeDeclaration> {
  const local = new Map<string, ts.FunctionLikeDeclaration>();
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) local.set(statement.name.text, statement);
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      const initializer = declaration.initializer;
      if (
        ts.isIdentifier(declaration.name) &&
        initializer &&
        (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
      )
        local.set(declaration.name.text, initializer);
    }
  }
  return local;
}

function isExported(statement: ts.Statement): boolean {
  return (
    ts.canHaveModifiers(statement) &&
    (ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false)
  );
}

type ImportedName = { file: string; name: string };
type ModuleFacts = {
  file: string;
  source: ts.SourceFile;
  useServer: boolean;
  local: Map<string, ts.FunctionLikeDeclaration>;
  /** Exported names: declared functions, and names re-exported from a further module. */
  exported: string[];
  /** Imported and re-exported names by local name, with the module and name they come from. */
  imports: Map<string, ImportedName>;
};

function exportedNames(statement: ts.Statement): string[] {
  if (ts.isExportDeclaration(statement) && statement.moduleSpecifier)
    return namedBindings(statement).map((binding) => binding.local);
  if (!isExported(statement)) return [];
  if (ts.isVariableStatement(statement))
    return statement.declarationList.declarations.map((declaration) => declaration.name.getText());
  return ts.isFunctionDeclaration(statement) && statement.name ? [statement.name.text] : [];
}

function moduleFacts(file: string, host: SourceHost): ModuleFacts | null {
  const text = host(file);
  if (text === null) return null;
  const source = parseProductSource(file, text);
  const imports = new Map<string, ImportedName>();
  for (const statement of source.statements) {
    const specifier = moduleSpecifierOf(statement);
    const target = specifier === null ? null : resolveModuleFile(file, specifier, host);
    if (target === null) continue;
    for (const binding of namedBindings(statement))
      imports.set(binding.local, { file: target, name: binding.exported });
  }
  return {
    file,
    source,
    useServer: isUseServerModule(source),
    local: localFunctions(source),
    exported: source.statements.flatMap(exportedNames),
    imports,
  };
}

/** The most writes per exported function: file, then name. Two is the finding, so a count stops there. */
type WriteCounts = Map<string, Map<string, number>>;
const FINDING_WRITES = 2;

/** The write count of every imported name that writes, by local name. */
function importedWriteCounts(facts: ModuleFacts, counts: WriteCounts): Map<string, number> {
  const writers = new Map<string, number>();
  for (const [local, imported] of facts.imports) {
    const writes = counts.get(imported.file)?.get(imported.name);
    if (writes) writers.set(local, writes);
  }
  return writers;
}

/**
 * Counts the writes of every exported function, through any number of
 * imported helpers: each pass counts with the helpers the passes before found,
 * until a pass changes nothing. Counts only rise and stop at two, so import
 * cycles end too.
 */
function writeCounts(modules: readonly ModuleFacts[]): WriteCounts {
  const counts: WriteCounts = new Map();
  for (let changed = true; changed; ) {
    changed = false;
    for (const facts of modules) {
      const writers = importedWriteCounts(facts, counts);
      const own = counts.get(facts.file) ?? new Map<string, number>();
      for (const name of facts.exported) {
        const declaration = facts.local.get(name);
        const scope: Scope = { local: facts.local, calling: new Set([name]), importedWriters: writers };
        const writes = Math.min(
          FINDING_WRITES,
          declaration ? functionWrites(declaration, scope) : (writers.get(name) ?? 0),
        );
        if (writes <= (own.get(name) ?? 0)) continue;
        own.set(name, writes);
        changed = true;
      }
      if (own.size > 0) counts.set(facts.file, own);
    }
  }
  return counts;
}

/** The top-level statement that declares the function, which its comment stands above. */
function declaringStatement(declaration: ts.Node): ts.Node {
  let node = declaration;
  while (!ts.isSourceFile(node.parent)) node = node.parent;
  return node;
}

/**
 * Every exported function of a `'use server'` module that writes twice on one
 * path without its own reason, and every reason that excuses no such function.
 */
function separateWriteProblems(files: readonly string[], host: SourceHost): string[] {
  const modules = files.flatMap((file) => moduleFacts(file, host) ?? []);
  const counts = writeCounts(modules);
  return modules.flatMap(({ file, source, useServer, local }) => {
    const reasons = callReasons(source, 'separate-writes', SEPARATE_WRITE_REASONS);
    const actions = useServer ? [...(counts.get(file) ?? [])] : [];
    const problems = actions.flatMap(([name, writes]) => {
      const declaration = local.get(name);
      if (writes < FINDING_WRITES || !declaration) return [];
      const problem = reasons.problemAt(declaringStatement(declaration));
      return problem === null ? [] : [`${file}::${name} ${problem}`];
    });
    const unused = reasons
      .unused()
      .map((line) => `${file}:${line} excuses no action that writes twice; remove the comment`);
    return [...problems, ...unused];
  });
}

test('Server Actions write related rows in one database function', () => {
  expect(
    separateWriteProblems(listProductSources(CALL_REASON_ROOTS['separate-writes']), repositorySources),
    'Move the related writes into one transaction-backed database function, or say above the action why they stay separate.',
  ).toEqual([]);
});

describe('the scan follows writes through imported helpers', () => {
  const planted: Record<string, string> = {
    'lib/probe/actions.ts': [
      "'use server';",
      "import { saveBoth } from './outer';",
      "import { saveOne } from '@/lib/probe/barrel';",
      "import { first } from './cycle-a';",
      'export async function twiceThroughHelpers() { await saveBoth(); }',
      'export async function onceThroughHelpers() { await saveOne(); }',
      'export async function twiceDirect() { await saveOne(); await saveOne(); }',
      'export async function eitherOne(flag: boolean) { if (flag) return saveOne(); await saveOne(); }',
      'export async function throughCycle() { await first(); }',
      '',
    ].join('\n'),
    'lib/probe/outer.ts': `import { saveOne as one } from './barrel';\nexport async function saveBoth() { await one(); await one(); }\n`,
    'lib/probe/barrel.ts': `export { saveOne } from './inner';\n`,
    'lib/probe/inner.ts': `import { db } from './db';\nexport async function saveOne() { await db.from('jobs').insert({}); }\n`,
    'lib/probe/cycle-a.ts': `import { second } from './cycle-b';\nexport async function first(): Promise<void> { await second(); }\n`,
    'lib/probe/cycle-b.ts': `import { first } from './cycle-a';\nimport { saveOne } from './inner';\nexport async function second(): Promise<void> { if (Date.now() < 0) return first(); await saveOne(); }\n`,
  };
  const findings = separateWriteProblems(Object.keys(planted), (file) => planted[file] ?? null).map(
    (problem) => problem.split(' ')[0],
  );

  test('two writes three imports deep, through a renamed import and a re-export, are found at the action', () => {
    expect(findings).toContain('lib/probe/actions.ts::twiceThroughHelpers');
    expect(findings).toContain('lib/probe/actions.ts::twiceDirect');
  });

  test('one write through helpers, alternative branches and an import cycle stay clean', () => {
    expect(findings.sort()).toEqual([
      'lib/probe/actions.ts::twiceDirect',
      'lib/probe/actions.ts::twiceThroughHelpers',
    ]);
  });
});

describe('an action states why its writes stay separate', () => {
  const WHY = 'the mail goes out between the two writes';
  const TWO_WRITES = "await db.rpc('reserve_mail'); await db.rpc('settle_mail');";
  /** The problems of a module whose actions are `[comment, body]`. */
  const problems = (...actions: [comment: string, body: string][]): string[] => {
    const text = [
      "'use server';",
      ...actions.map(
        ([comment, body], index) => `${comment}\nexport async function act${index}() { ${body} }`,
      ),
    ].join('\n');
    return separateWriteProblems(['lib/probe/actions.ts'], (file) =>
      file === 'lib/probe/actions.ts' ? text : null,
    );
  };

  test('a full reason excuses its action and no other', () => {
    const reason = `// separate-writes: outside-system — ${WHY}`;
    expect(problems([reason, TWO_WRITES])).toEqual([]);
    expect(problems([reason, TWO_WRITES], ['', TWO_WRITES])).toEqual([
      'lib/probe/actions.ts::act1 has no "// separate-writes: <reason> — <why>" comment directly above it',
    ]);
  });

  test('an unknown reason, a missing explanation and a reason without two writes are refused', () => {
    expect(problems([`// separate-writes: reviewed — ${WHY}`, TWO_WRITES])[0]).toContain(
      'has the unknown separate-writes reason "reviewed"',
    );
    expect(problems(['// separate-writes: independent — by design', TWO_WRITES])).toEqual([
      'lib/probe/actions.ts::act0 needs a "— <why>" of 30 or more characters',
    ]);
    expect(problems([`// separate-writes: independent — ${WHY}`, "await db.rpc('settle_mail');"])).toEqual([
      'lib/probe/actions.ts:2 excuses no action that writes twice; remove the comment',
    ]);
  });

  test('a write through a variable, a local function or a quoted name is a write', () => {
    const insert = "await db.from('jobs').insert(job);";
    for (const second of [
      "const q = db.from('job_assignments'); await q.insert(row);",
      "let q; q = db.from('job_assignments'); await q.insert(row);",
      "const base = () => db.from('job_assignments'); await base().insert(row);",
      "await db.from('job_assignments')['insert'](row);",
      "await db['from']('job_assignments').insert(row);",
      "await (db.from('job_assignments').insert)(row);",
      "await db['rpc']('assign_job', row);",
      "await (db.rpc)('assign_job', row);",
      'await db.rpc(operation, row);',
    ]) {
      expect(problems(['', `${insert} ${second}`])).toHaveLength(1);
      // The attempt counter beside them hides neither.
      expect(problems(['', `await db.rpc('consume_rate_limit'); ${insert} ${second}`])).toHaveLength(1);
    }
    for (const harmless of [
      "const q = db.from('job_assignments'); await q.select('id');",
      'const seen = new Set(); seen.delete(row);',
      "const { data: rows } = await db.from('job_assignments').select('id'); rows.update(row);",
      "await db.storage.from('files').update(row);",
    ])
      expect(problems(['', `${insert} ${harmless}`])).toEqual([]);
  });

  test('an attempt counter is no related write, and a queued file is one', () => {
    expect(problems(['', "await db.rpc('consume_rate_limit'); await db.rpc('create_case');"])).toEqual([]);
    // The signature upload of #2008 queued its key in a statement of its own.
    expect(
      problems(['', "await db.rpc('reserve_signature'); await db.rpc('queue_storage_purge');"]),
    ).toHaveLength(1);
  });
});

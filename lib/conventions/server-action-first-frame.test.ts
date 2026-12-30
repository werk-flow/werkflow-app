import { expect, test } from 'bun:test';
import ts from 'typescript';
import { parseProductSource } from './product-sources';
import {
  actionImports,
  componentModule,
  FEEDBACK_OWNER_HOOKS,
  findClientModules,
  isCallee,
  isImmediatelyInvoked,
  moduleImports,
  acrossPaths,
  type Feedback,
  OPTIMISTIC_OWNER_HOOKS,
  parsedSources,
  PENDING_FLAG_SETTER,
  PENDING_SUBJECT_SETTER,
  sourceOf,
  stronger,
} from './server-action-feedback-scan';
import pendingOnlyWrites from './pending-only-writes.json';
import { isReadAction, staleReviewedReads } from './server-action-reads';

// Tier 2 for immediate feedback (AGENTS.md "2. Performance and immediate
// feedback": never wait for the network before you acknowledge an action).
//
// Client code and the Server Action imports are read as
// lib/conventions/server-action-feedback-scan.ts defines them.
//
// A use is a call of a Server Action or its value passed on: a value import
// from a module that starts with 'use server' (type-only imports and
// type-only specifiers do not count). A use is a write unless the action is a
// read by lib/conventions/server-action-reads.ts: the background-read registry
// imports it or reviewed-read-actions.json names it. A name never decides.
//
// A write is acknowledged in its first frame when the use sits
//   1. inside an argument of an owner call: a FEEDBACK_OWNER_HOOKS hook, a
//      name bound to such a hook's result, a runner by convention
//      (RUNNER_NAME), or a wrapper: a function anywhere in client code that
//      invokes one of its parameters in an acknowledged place (`perform(scope,
//      task)` around `busy.run`);
//   2. after a first-frame change earlier in the same function: a pending
//      flag (PENDING_FLAG_SETTER, PENDING_SUBJECT_SETTER; the pending-state
//      test in server-action-feedback.test.ts admits one only from
//      HAND_PENDING_STATE), a progress banner, or an optimistic `insert`,
//      `update` or `remove` of a useOptimisticList (bound here, received by
//      its type, or any object this module also reverts with a message);
//   3. inside a callback prop (`<ReasonDialog onSubmit={...}>`,
//      `useForm({ onSubmit })`, `editableConfig.onSave` of a `MetadataField[]`)
//      that the receiving module calls in an acknowledged place; or
//   4. inside a named function that is used in such a place: followed through
//      its local references, through the client modules that import it, and
//      through one `const` its result is stored in, up to four steps.
// REVIEWED_USES holds the reasoned exceptions; an entry that matches no
// finding fails, so the list only describes the code.

/** The name an owner's runner carries, bound here or received from the caller. */
const RUNNER_NAME = /^run([A-Z]\w*)?$/;

const OPTIMISTIC_METHODS = new Set(['insert', 'update', 'remove']);

/** The declared type of an optimistic change that the caller hands over. */
const RECEIVED_OPTIMISTIC_TYPE = /Optimistic.*\['(insert|update|remove)'\]$/;

/** The declared type of a received runner that applies the change before it calls the action. */
const RECEIVED_OPTIMISTIC_RUNNER = /\bOptimisticOperation\b/;

const MAX_DEPTH = 4;

/**
 * Why a write waits for the server's answer (realtime-and-caching.md,
 * "Feedback and stability"). `baseline` marks a write that should become
 * optimistic: that debt only shrinks (lib/testing/publication/shrink-only-lists.ts),
 * and the UI overhaul's screen waves empty it. A write with another reason may join.
 */
const PENDING_REASONS: ReadonlySet<string> = new Set([
  'money',
  'recorded-time',
  'irreversible',
  'server-only-check',
  'baseline',
]);

/** `file::action` -> where the write shows that it waits, and why it waits. */
const PENDING_ONLY_WRITES: Readonly<Record<string, { pending: string; reason: string }>> = pendingOnlyWrites;

/** "file::actionName" -> why this write needs no owner hook in this file. */
const REVIEWED_USES: Readonly<Record<string, string>> = {
  'components/kalender/use-calendar-preferences.ts::saveCalendarPreferences':
    'updatePreferences applies the preference to the view at once; the debounced save only persists it, and a failure costs nothing visible',
  'components/organization/organization-context.tsx::setActiveOrgCookie':
    'the mount effect syncs a fallback organization into the cookie without a user action; the user-initiated switch raises setIsSwitchingOrg first',
  'components/service/use-maintenance-coverage-form.ts::createMaintenanceCoverage':
    'deferred submit: onSubmitted hands the draft with the result promise to useMaintenancePendingCreates, which shows the pending row in the same frame',
  'components/service/use-maintenance-plan-form.ts::createMaintenancePlan':
    'deferred submit: onSubmitted hands the draft with the result promise to useMaintenancePendingCreates, which shows the pending row in the same frame',
  'components/service/use-service-case-form.ts::createServiceCase':
    'deferred submit: onSubmitted hands the draft with the result promise to the service case list, which shows the pending row in the same frame',
};

function isValueReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isImportSpecifier(parent) || ts.isImportClause(parent)) return false;
  if ((ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent)) && parent.name === node)
    return false;
  for (let current: ts.Node = parent; !ts.isSourceFile(current); current = current.parent) {
    if (ts.isTypeQueryNode(current) || ts.isTypeReferenceNode(current)) return false;
  }
  return true;
}

const hookFeedback = (hook: string): Feedback =>
  OPTIMISTIC_OWNER_HOOKS.has(hook) ? 'optimistic' : 'pending';

type Owners = {
  /** Local name -> the owner hook whose result it holds. */
  bound: Map<string, string>;
  optimisticObjects: Set<string>;
  optimisticFunctions: Set<string>;
  optimisticChannels: Set<string>;
};

function ownerHookName(initializer: ts.Expression | undefined): string | null {
  let expression = initializer;
  while (expression && (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression)))
    expression = expression.expression;
  if (!expression || !ts.isCallExpression(expression) || !ts.isIdentifier(expression.expression)) return null;
  const name = expression.expression.text;
  return name in FEEDBACK_OWNER_HOOKS ? name : null;
}

/** Names bound to an owner hook's result, and the optimistic overlays and changes of this module. */
function collectOwners(source: ts.SourceFile): Owners {
  const owners: Owners = {
    bound: new Map(),
    optimisticObjects: new Set(),
    optimisticFunctions: new Set(),
    optimisticChannels: new Set(),
  };
  function bindOptimistic(pattern: ts.ObjectBindingPattern): void {
    for (const element of pattern.elements) {
      const property = (element.propertyName ?? element.name).getText(source);
      if (ts.isIdentifier(element.name) && OPTIMISTIC_METHODS.has(property))
        owners.optimisticFunctions.add(element.name.text);
    }
  }
  function visit(node: ts.Node): void {
    if (ts.isVariableDeclaration(node)) {
      const hook = ownerHookName(node.initializer);
      const initializer = node.initializer;
      if (
        initializer &&
        ts.isCallExpression(initializer) &&
        ts.isIdentifier(initializer.expression) &&
        initializer.expression.text === 'createOptimisticChannel' &&
        ts.isIdentifier(node.name)
      )
        owners.optimisticChannels.add(node.name.text);
      if (hook === 'useOptimisticList') {
        if (ts.isIdentifier(node.name)) owners.optimisticObjects.add(node.name.text);
        else if (ts.isObjectBindingPattern(node.name)) bindOptimistic(node.name);
      } else if (hook !== null) {
        if (ts.isIdentifier(node.name)) owners.bound.set(node.name.text, hook);
        else if (ts.isObjectBindingPattern(node.name))
          for (const element of node.name.elements)
            if (ts.isIdentifier(element.name)) owners.bound.set(element.name.text, hook);
      } else if (
        initializer &&
        ts.isIdentifier(initializer) &&
        owners.optimisticObjects.has(initializer.text) &&
        ts.isObjectBindingPattern(node.name)
      ) {
        bindOptimistic(node.name);
      }
    }
    // `list.revert(ids, revertMessage, show)` marks `list` as an optimistic overlay, received or bound.
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.name.text === 'revert' &&
      node.arguments.length === 3
    )
      owners.optimisticObjects.add(node.expression.expression.text);
    if (
      (ts.isPropertySignature(node) || ts.isParameter(node)) &&
      node.type &&
      ts.isIdentifier(node.name) &&
      RECEIVED_OPTIMISTIC_TYPE.test(node.type.getText(source))
    )
      owners.optimisticFunctions.add(node.name.text);
    // `run: (operation: OptimisticOperation) => ...`: the calendar's useOptimisticRun runner, received.
    if (
      (ts.isPropertySignature(node) || ts.isParameter(node)) &&
      node.type &&
      ts.isIdentifier(node.name) &&
      RUNNER_NAME.test(node.name.text) &&
      RECEIVED_OPTIMISTIC_RUNNER.test(node.type.getText(source))
    )
      owners.bound.set(node.name.text, 'useOptimisticRun');
    ts.forEachChild(node, visit);
  }
  visit(source);
  return owners;
}

/** Functions in client code that invoke a parameter in an acknowledged place, with what that place shows. */
const wrapperNames = new Map<string, Feedback>();

/** What an owner call shows for the work it is given; null when the call is no owner. */
function ownerCallFeedback(call: ts.CallExpression, owners: Owners): Feedback | null {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) {
    if (callee.text in FEEDBACK_OWNER_HOOKS) return hookFeedback(callee.text);
    const hook = owners.bound.get(callee.text);
    if (hook !== undefined) return hookFeedback(hook);
    return wrapperNames.get(callee.text) ?? (RUNNER_NAME.test(callee.text) ? 'pending' : null);
  }
  if (!ts.isPropertyAccessExpression(callee)) return null;
  const hook = ts.isIdentifier(callee.expression) ? owners.bound.get(callee.expression.text) : undefined;
  if (hook !== undefined) return hookFeedback(hook);
  return wrapperNames.get(callee.name.text) ?? (RUNNER_NAME.test(callee.name.text) ? 'pending' : null);
}

function isProgressBanner(call: ts.CallExpression): boolean {
  const [options] = call.arguments;
  if (!ts.isIdentifier(call.expression) || call.expression.text !== 'showBanner') return false;
  if (!options || !ts.isObjectLiteralExpression(options)) return false;
  return options.properties.some(
    (property) =>
      ts.isPropertyAssignment(property) &&
      property.name.getText() === 'variant' &&
      ts.isStringLiteral(property.initializer) &&
      property.initializer.text === 'progress',
  );
}

/** `inviteCreations.publish({ kind: 'insert', ... })` on a createOptimisticChannel. */
function isChannelInsert(call: ts.CallExpression, owners: Owners): boolean {
  const callee = call.expression;
  const [event] = call.arguments;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'publish') return false;
  if (!ts.isIdentifier(callee.expression) || !owners.optimisticChannels.has(callee.expression.text))
    return false;
  return (
    event !== undefined &&
    ts.isObjectLiteralExpression(event) &&
    event.properties.some(
      (property) =>
        ts.isPropertyAssignment(property) &&
        property.name.getText() === 'kind' &&
        ts.isStringLiteral(property.initializer) &&
        property.initializer.text === 'insert',
    )
  );
}

/** An optimistic change applied, or a pending flag raised or a progress banner shown; null for any other call. */
function firstFrameChange(call: ts.CallExpression, owners: Owners): Feedback | null {
  const callee = call.expression;
  if (isChannelInsert(call, owners)) return 'optimistic';
  if (isProgressBanner(call)) return 'pending';
  if (ts.isIdentifier(callee)) {
    if (owners.optimisticFunctions.has(callee.text)) return 'optimistic';
    const [value] = call.arguments;
    if (value === undefined) return null;
    if (value.kind === ts.SyntaxKind.TrueKeyword)
      return PENDING_FLAG_SETTER.test(callee.text) ? 'pending' : null;
    return PENDING_SUBJECT_SETTER.test(callee.text) &&
      value.kind !== ts.SyntaxKind.FalseKeyword &&
      value.kind !== ts.SyntaxKind.NullKeyword
      ? 'pending'
      : null;
  }
  return ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    owners.optimisticObjects.has(callee.expression.text) &&
    OPTIMISTIC_METHODS.has(callee.name.text)
    ? 'optimistic'
    : null;
}

/** The name a function is reachable under: its declaration, its `const`, or its `useCallback` `const`. */
function functionName(node: ts.Node): ts.Identifier | null {
  if (ts.isFunctionDeclaration(node)) return node.name ?? null;
  let current: ts.Node = node;
  if (ts.isCallExpression(current.parent) && current.parent.arguments[0] === current)
    current = current.parent;
  const parent = current.parent;
  if (ts.isVariableDeclaration(parent) && parent.initializer === current && ts.isIdentifier(parent.name))
    return parent.name;
  return null;
}

function isExportedAtTopLevel(name: ts.Identifier): boolean {
  let statement: ts.Node = name.parent;
  if (ts.isVariableDeclaration(statement)) statement = statement.parent.parent;
  return (
    ts.isSourceFile(statement.parent) &&
    ts.canHaveModifiers(statement) &&
    (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
  );
}

type Analysis = {
  file: string;
  source: ts.SourceFile;
  owners: Owners;
  identifiers: Map<string, ts.Identifier[]>;
  imports: Map<string, string>;
};

const analyses = new Map<string, Analysis>();

function analysisOf(file: string): Analysis {
  const cached = analyses.get(file);
  if (cached) return cached;
  const source = sourceOf(file);
  const identifiers = new Map<string, ts.Identifier[]>();
  function visit(node: ts.Node): void {
    if (ts.isIdentifier(node)) {
      const list = identifiers.get(node.text);
      if (list) list.push(node);
      else identifiers.set(node.text, [node]);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  const imports = new Map(moduleImports(file, true).map(({ local, module }) => [local, module]));
  const analysis = { file, source, owners: collectOwners(source), identifiers, imports };
  analyses.set(file, analysis);
  return analysis;
}

/** "module#exportName" -> the client modules that import it, with the local name. */
const importers = new Map<string, { file: string; local: string }[]>();

/**
 * The strongest first-frame change earlier in `body` than the use. A function
 * declared or stored there runs later, so its body does not count; a callback
 * handed to a call (`ids.forEach((id) => list.remove(id))`) and an
 * immediately invoked function do. An `if` before the use is optimistic only
 * when every branch is; of an `if` around it, the use's branch counts.
 */
function firstFrameChangeBefore(use: ts.Node, body: ts.Node, analysis: Analysis): Feedback | null {
  const usePosition = use.getStart(analysis.source);
  function changesIn(node: ts.Node | undefined): Feedback | null {
    if (node === undefined || node.getStart(analysis.source) >= usePosition) return null;
    if (ts.isFunctionLike(node) && !isImmediatelyInvoked(node) && !isCallArgument(node)) return null;
    if (ts.isIfStatement(node)) {
      const branches = [node.thenStatement, node.elseStatement];
      const onPath = branches.find((branch) => branch && branch.pos <= use.pos && use.end <= branch.end);
      const taken = onPath ? changesIn(onPath) : acrossPaths(null, branches.map(changesIn));
      return stronger(changesIn(node.expression), taken);
    }
    let found = ts.isCallExpression(node) ? firstFrameChange(node, analysis.owners) : null;
    ts.forEachChild(node, (child) => {
      if (found !== 'optimistic') found = stronger(found, changesIn(child));
    });
    return found;
  }
  return changesIn(body);
}

function isCallArgument(node: ts.Node): boolean {
  return ts.isCallExpression(node.parent) && node.parent.arguments.some((argument) => argument === node);
}

function isLiteralWrapper(node: ts.Node): boolean {
  return (
    ts.isObjectLiteralExpression(node) ||
    ts.isArrayLiteralExpression(node) ||
    ts.isPropertyAssignment(node) ||
    ts.isConditionalExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isSpreadElement(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  );
}

/** Type names of the declaration an object literal is written for: `const fields: MetadataField[] = [{ ... }]`. */
function declaredTypeNames(literal: ts.Node): string[] {
  let current = literal;
  while (isLiteralWrapper(current.parent)) current = current.parent;
  const holder = current.parent;
  let type: ts.TypeNode | undefined;
  if (ts.isVariableDeclaration(holder)) type = holder.type;
  if (ts.isReturnStatement(holder) || (ts.isArrowFunction(holder) && holder.body === current)) {
    let fn: ts.Node = holder;
    while (!ts.isFunctionLike(fn) && !ts.isSourceFile(fn)) fn = fn.parent;
    if (ts.isFunctionLike(fn)) type = fn.type;
  }
  const names: string[] = [];
  function visit(node: ts.Node): void {
    if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) names.push(node.typeName.text);
    ts.forEachChild(node, visit);
  }
  if (type) visit(type);
  return names;
}

/** The module that receives `node` as a callback prop, and the prop's name. */
function callbackProps(node: ts.Node, analysis: Analysis): { module: string; prop: string }[] {
  const parent = node.parent;
  if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent)) {
    const prop = parent.parent.name.getText(analysis.source);
    const element = parent.parent.parent.parent;
    if (!ts.isJsxOpeningElement(element) && !ts.isJsxSelfClosingElement(element)) return [];
    return [{ module: componentModule(element.tagName.getText(analysis.source), analysis), prop }];
  }
  if (!ts.isPropertyAssignment(parent) || !ts.isIdentifier(parent.name) || parent.initializer !== node)
    return [];
  const prop = parent.name.text;
  const call = parent.parent.parent;
  if (ts.isCallExpression(call) && ts.isIdentifier(call.expression))
    return [{ module: analysis.imports.get(call.expression.text) ?? analysis.file, prop }];
  return declaredTypeNames(parent.parent).flatMap((name) => {
    const typeModule = analysis.imports.get(name);
    return typeModule === undefined ? [] : [{ module: typeModule, prop }];
  });
}

/** What the receiving module shows where it calls its `prop` callback, or hands it on to a call or a JSX prop. */
function callbackPropFeedback(module: string, prop: string, depth: number): (Feedback | null)[] {
  const analysis = analysisOf(module);
  return feedbackOfEach(
    (analysis.identifiers.get(prop) ?? [])
      .filter((reference) => isCallee(reference) || isCallArgument(reference) || isForwardedProp(reference))
      .map((reference) => ({ reference, analysis })),
    depth + 1,
  );
}

/** `<TextBlockDialog onSave={onSave} />`: the received callback handed on unchanged. */
function isForwardedProp(reference: ts.Node): boolean {
  return ts.isJsxExpression(reference.parent) && ts.isJsxAttribute(reference.parent.parent);
}

/**
 * The feedback of each of several uses: the alternative paths to one write. A
 * reference that shows nothing and is no call (a type member, a returned
 * property, a read of a stored result) is no path of its own.
 */
function feedbackOfEach(
  uses: readonly { reference: ts.Node; analysis: Analysis }[],
  depth: number,
): (Feedback | null)[] {
  return uses.flatMap(({ reference, analysis }) => {
    const feedback = feedbackOf(reference, analysis, depth);
    return feedback === null && !isCallee(reference) ? [] : [feedback];
  });
}

/** Where else a named function, or the `const` that stores its result, is used. */
function usesOf(name: ts.Identifier, analysis: Analysis): { reference: ts.Identifier; analysis: Analysis }[] {
  const uses = (analysis.identifiers.get(name.text) ?? [])
    .filter((reference) => reference !== name)
    .map((reference) => ({ reference, analysis }));
  if (!isExportedAtTopLevel(name)) return uses;
  for (const { file, local } of importers.get(`${analysis.file}#${name.text}`) ?? []) {
    const importer = analysisOf(file);
    for (const reference of importer.identifiers.get(local) ?? [])
      if (isValueReference(reference)) uses.push({ reference, analysis: importer });
  }
  return uses;
}

/** `const steps = build(...).map(...)`: the `const` a call's result lands in. */
function storedResult(reference: ts.Node): ts.Identifier | null {
  let current: ts.Node = reference;
  while (
    (ts.isCallExpression(current.parent) && current.parent.expression === current) ||
    (ts.isPropertyAccessExpression(current.parent) && current.parent.expression === current) ||
    ts.isAwaitExpression(current.parent)
  )
    current = current.parent;
  const parent = current.parent;
  return ts.isVariableDeclaration(parent) && parent.initializer === current && ts.isIdentifier(parent.name)
    ? parent.name
    : null;
}

/**
 * What the use shows in its first frame: optimistic when an optimistic change
 * acknowledges it anywhere on its path, pending when only a pending state does,
 * null when nothing does.
 */
function feedbackOf(use: ts.Node, analysis: Analysis, depth = 0): Feedback | null {
  if (depth > MAX_DEPTH) return null;
  let found: Feedback | null = null;
  if (depth > 0) {
    const stored = storedResult(use);
    if (stored) found = acrossPaths(null, feedbackOfEach(usesOf(stored, analysis), depth + 1));
  }
  // `<Dialog onSave={save} />`: the name itself is the callback prop.
  for (const { module, prop } of callbackProps(use, analysis))
    found = acrossPaths(found, callbackPropFeedback(module, prop, depth));
  let isInnermostFunction = true;
  for (
    let child: ts.Node = use, current = use.parent;
    found !== 'optimistic' && !ts.isSourceFile(current);
    child = current, current = current.parent
  ) {
    if (ts.isCallExpression(current) && current.arguments.some((argument) => argument === child))
      found = stronger(found, ownerCallFeedback(current, analysis.owners));
    for (const { module, prop } of callbackProps(current, analysis))
      found = acrossPaths(found, callbackPropFeedback(module, prop, depth));
    if (!ts.isFunctionLike(current)) continue;
    const body = 'body' in current ? current.body : undefined;
    if (isInnermostFunction && body) found = stronger(found, firstFrameChangeBefore(use, body, analysis));
    // `void (async () => { await save(); })()` and `run(id, async () => { await save(); })` run in
    // the frame of the function around them.
    isInnermostFunction = isImmediatelyInvoked(current) || isCallArgument(current);
    const name = functionName(current);
    if (name !== null) found = acrossPaths(found, feedbackOfEach(usesOf(name, analysis), depth + 1));
  }
  return found;
}

/** Functions that invoke a parameter in an acknowledged place; their names become owner calls. */
function discoverWrappers(modules: readonly string[]): void {
  for (let round = 0; round < 3; round++) {
    const before = wrapperNames.size;
    for (const file of modules) {
      const analysis = analysisOf(file);
      function visit(node: ts.Node): void {
        if (ts.isFunctionLike(node) && node.parameters.length > 0) {
          const name = functionName(node);
          const feedback = name && !wrapperNames.has(name.text) ? parameterFeedback(node, analysis) : null;
          if (name && feedback) wrapperNames.set(name.text, feedback);
        }
        ts.forEachChild(node, visit);
      }
      visit(analysis.source);
    }
    if (wrapperNames.size === before) return;
  }
}

/** What the function shows where it invokes a parameter; null when it invokes none in an acknowledged place. */
function parameterFeedback(fn: ts.SignatureDeclaration, analysis: Analysis): Feedback | null {
  const paths: (Feedback | null)[] = [];
  for (const parameter of fn.parameters) {
    if (!ts.isIdentifier(parameter.name)) continue;
    const parameterName = parameter.name;
    // A callback parameter: invoked here, or handed on when its declared type is a function.
    const isCallback = parameter.type !== undefined && ts.isFunctionTypeNode(parameter.type);
    const invocations = (analysis.identifiers.get(parameterName.text) ?? []).filter(
      (reference) =>
        reference !== parameterName &&
        reference.pos >= fn.pos &&
        reference.end <= fn.end &&
        (isCallee(reference) || (isCallback && ts.isCallExpression(reference.parent))),
    );
    paths.push(
      ...feedbackOfEach(
        invocations.map((reference) => ({ reference, analysis })),
        MAX_DEPTH,
      ),
    );
  }
  return acrossPaths(null, paths);
}

type Use = { key: string; location: string; call: boolean; write: boolean; feedback: Feedback | null };

function serverActionUses(file: string): Use[] {
  const actions = actionImports(file);
  if (actions.size === 0) return [];
  const analysis = analysisOf(file);
  const uses: Use[] = [];
  for (const [local, { imported, module }] of actions) {
    for (const reference of analysis.identifiers.get(local) ?? []) {
      if (!isValueReference(reference)) continue;
      const write = !isReadAction(module, imported);
      const line =
        analysis.source.getLineAndCharacterOfPosition(reference.getStart(analysis.source)).line + 1;
      uses.push({
        key: `${file}::${imported}`,
        location: `${file}:${line} ${imported}`,
        call: isCallee(reference),
        write,
        feedback: write ? feedbackOf(reference, analysis) : null,
      });
    }
  }
  return uses;
}

/** Where a pending write shows that it waits: in its dialog, or inline on the page. */
type PendingClass = 'dialog' | 'inline';

/** A module that renders or drives a dialog: its path, or a value import, names a dialog or sheet. */
const DIALOG_MODULE = /(dialog|sheet)[\w-]*\.tsx?$/;

function isDialogModule(file: string): boolean {
  return DIALOG_MODULE.test(file) || moduleImports(file).some(({ module }) => DIALOG_MODULE.test(module));
}

/**
 * Each write's first-frame class by `file::action`: optimistic when every use
 * shows the change itself; otherwise pending, in a dialog when the module of
 * a pending use is a dialog module. A REVIEWED_USES write is left out.
 */
function classifyWrites(
  uses: readonly Use[],
  reviewed: Readonly<Record<string, string>>,
): Map<string, 'optimistic' | PendingClass> {
  const classes = new Map<string, 'optimistic' | PendingClass>();
  for (const use of uses) {
    if (!use.write || reviewed[use.key] !== undefined) continue;
    const current = classes.get(use.key);
    if (use.feedback === 'optimistic') {
      if (current === undefined) classes.set(use.key, 'optimistic');
      continue;
    }
    const file = use.key.slice(0, use.key.indexOf('::'));
    const pendingClass: PendingClass = isDialogModule(file) ? 'dialog' : 'inline';
    if (current === undefined || current === 'optimistic' || pendingClass === 'dialog')
      classes.set(use.key, pendingClass);
  }
  return classes;
}

let scanned: Use[] | undefined;

/** Every Server Action use in client code, classified; the scan runs once per test file. */
function scanClientCode(): Use[] {
  if (scanned) return scanned;
  const modules = findClientModules();
  for (const file of modules) {
    for (const { local, imported, module } of moduleImports(file)) {
      const key = `${module}#${imported}`;
      importers.set(key, [...(importers.get(key) ?? []), { file, local }]);
    }
  }
  discoverWrappers(modules);
  scanned = modules.flatMap(serverActionUses);
  return scanned;
}

test('every Server Action write in client code shows feedback in its first frame', () => {
  const findings = scanClientCode().filter((use) => use.write && use.feedback === null);
  const findingKeys = new Set(findings.map((use) => use.key));
  expect(
    findings.filter((use) => REVIEWED_USES[use.key] === undefined).map((use) => use.location),
    'Route the write through useServerAction or another FEEDBACK_OWNER_HOOKS owner, so pending, busy or optimistic state shows before the await, or add the use to REVIEWED_USES with the reason.',
  ).toEqual([]);
  expect(
    Object.keys(REVIEWED_USES).filter((key) => !findingKeys.has(key)),
    'These REVIEWED_USES entries match no finding; remove them.',
  ).toEqual([]);
});

test('every pending-only write is on the pending-only list with its reason', () => {
  const classes = classifyWrites(scanClientCode(), REVIEWED_USES);
  const pending = Object.fromEntries(
    [...classes].filter((entry): entry is [string, PendingClass] => entry[1] !== 'optimistic'),
  );
  const listed = Object.fromEntries(
    Object.entries(PENDING_ONLY_WRITES).map(([key, entry]) => [key, entry.pending]),
  );
  expect(
    Object.keys(pending).filter((key) => !(key in listed)),
    'Make these writes optimistic: change the screen before the await and revert with a message on failure (realtime-and-caching.md, "Feedback and stability"). A write that must wait for the server (money, recorded time, irreversible, a server-only check) joins pending-only-writes.json with its reason, which needs the owner\'s growth label.',
  ).toEqual([]);
  expect(
    Object.keys(listed).filter((key) => !(key in pending)),
    'These pending-only-writes.json entries are optimistic now or gone: remove them.',
  ).toEqual([]);
  expect(
    Object.keys(listed).filter((key) => key in pending && listed[key] !== pending[key]),
    'The recorded pending class (dialog or inline) differs from the scan: update it.',
  ).toEqual([]);
  expect(
    Object.entries(PENDING_ONLY_WRITES)
      .filter(([, entry]) => !PENDING_REASONS.has(entry.reason))
      .map(([key]) => key),
    `Give each entry one of these reasons: ${[...PENDING_REASONS].join(', ')}.`,
  ).toEqual([]);
});

/** The Server Action uses of a fixture client module that imports `updateJob` and `getJobDetails`. */
function fixtureUses(name: string, body: string, extraImports: readonly string[] = []): Use[] {
  const file = `components/fixtures/${name}.tsx`;
  const header = [
    "'use client';",
    "import { useState } from 'react';",
    "import { useServerAction } from '@/hooks/use-server-action';",
    "import { useBusyIds } from '@/hooks/use-busy-id';",
    "import { useOptimisticList } from '@/hooks/use-optimistic-list';",
    "import { getJobDetails, updateJob } from '@/lib/jobs/actions';",
    "import type { createJob } from '@/lib/jobs/actions';",
    ...extraImports,
  ].join('\n');
  parsedSources.set(file, parseProductSource(file, `${header}\n${body}`));
  return serverActionUses(file);
}

/** The unacknowledged writes of a fixture client module. */
function fixtureFindings(name: string, body: string): string[] {
  return fixtureUses(name, body)
    .filter((use) => use.write && use.feedback === null)
    .map((use) => use.key);
}

/** The first-frame class of each write of a fixture client module. */
function fixtureClasses(name: string, body: string, extraImports: readonly string[] = []): string[] {
  return [...classifyWrites(fixtureUses(name, body, extraImports), {}).values()];
}

test('the scan accepts owner hooks and earlier pending flags and rejects a bare await', () => {
  const save = `export function Save() { const [isSaving, setIsSaving] = useState(false); const busy = useBusyIds();`;
  expect(fixtureFindings('bare', `${save} return async () => { await updateJob('j', {}); }; }`)).toEqual([
    'components/fixtures/bare.tsx::updateJob',
  ]);
  expect(
    fixtureFindings(
      'late-flag',
      `${save} return async () => { await updateJob('j', {}); setIsSaving(true); }; }`,
    ),
  ).toEqual(['components/fixtures/late-flag.tsx::updateJob']);
  expect(
    fixtureFindings('flag', `${save} return async () => { setIsSaving(true); await updateJob('j', {}); }; }`),
  ).toEqual([]);
  expect(fixtureFindings('owner', `${save} return useServerAction(() => updateJob('j', {})); }`)).toEqual([]);
  expect(fixtureFindings('busy', `${save} return () => busy.run('j', () => updateJob('j', {})); }`)).toEqual(
    [],
  );
  expect(
    fixtureFindings(
      'helper',
      `${save} async function persist() { await updateJob('j', {}); } return useServerAction(async () => persist()); }`,
    ),
  ).toEqual([]);
  expect(fixtureFindings('read', `export async function load() { return getJobDetails('j'); }`)).toEqual([]);
  // A write named like a read is a write: only the registry and REVIEWED_READS name reads.
  const renamed = `import { getArchivedJob } from '@/lib/jobs/actions';\nexport const run = () => getArchivedJob();`;
  expect(fixtureFindings('renamed', renamed)).toEqual(['components/fixtures/renamed.tsx::getArchivedJob']);
  expect(staleReviewedReads(), 'Remove these stale REVIEWED_READS entries.').toEqual([]);
});

test('the scan tells optimistic writes from pending ones, and a dialog from inline', () => {
  const list = `const list = useOptimisticList({ items: [], getId: (row: { id: string }) => row.id });`;
  const save = `export function Save() { const [isSaving, setIsSaving] = useState(false); ${list}`;
  const persist = `async function persist() { await updateJob('j', {}); }`;
  const optimistic = `async function optimistic() { list.update('j', { id: 'j' }); await persist(); }`;
  const dialog = ["import { Dialog } from '@/components/ui/dialog';"];
  const cases: readonly [name: string, body: string, expected: string, imports?: string[]][] = [
    [
      'optimistic',
      `${save} return async () => { list.update('j', { id: 'j' }); await updateJob('j', {}); }; }`,
      'optimistic',
    ],
    ['inline', `${save} return async () => { setIsSaving(true); await updateJob('j', {}); }; }`, 'inline'],
    ['in-dialog', `${save} return useServerAction(() => updateJob('j', {})); }`, 'dialog', dialog],
    // One pending use makes the write pending, however many uses are optimistic.
    [
      'mixed',
      `export function A() { ${list} return async () => { list.remove('j'); await updateJob('j', {}); }; } export function B() { return useServerAction(() => updateJob('j', {})); }`,
      'inline',
    ],
    // A shared helper is pending when one of its callers waits for it, or shows nothing.
    [
      'shared-save',
      `${save} ${persist} const pending = useServerAction(persist); ${optimistic} return { pending, optimistic }; }`,
      'inline',
    ],
    [
      'bare-caller',
      `${save} ${persist} ${optimistic} async function bare() { await persist(); } return { optimistic, bare }; }`,
      'inline',
    ],
    // A change inside a function declared before the write runs only when it is called.
    [
      'deferred-change',
      `${save} return async () => { setIsSaving(true); const apply = () => list.update('j', { id: 'j' }); await updateJob('j', {}); apply(); }; }`,
      'inline',
    ],
    // A change on one branch only does not show on the other.
    [
      'one-branch',
      `${save} return async (leaves: boolean) => { if (leaves) list.remove('j'); await updateJob('j', {}); }; }`,
      'inline',
    ],
    [
      'both-branches',
      `${save} return async (at: boolean) => { if (at) list.remove('j'); else list.update('j', { id: 'j' }); await updateJob('j', {}); }; }`,
      'optimistic',
    ],
    // A callback handed to a runner runs now, after the change before it.
    [
      'runner-callback',
      `${save} const busy = useBusyIds(); return () => { list.update('j', { id: 'j' }); void busy.run('j', async () => { await updateJob('j', {}); }); }; }`,
      'optimistic',
    ],
  ];
  for (const [name, body, expected, imports] of cases)
    expect(fixtureClasses(name, body, imports), name).toEqual([expected]);
});

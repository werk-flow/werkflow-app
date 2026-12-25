import { existsSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import ts from 'typescript';
import { listProductSources, parseProductSource, repositoryRoot } from './product-sources';

// The client code and Server Action imports that the feedback conventions
// read: lib/conventions/server-action-first-frame.test.ts (every write shows
// feedback in its first frame) and lib/conventions/server-action-feedback.test.ts
// (pending state of a write has one owner).
//
// Client code: a module with the 'use client' directive, and every product
// module without a directive that client code imports. Server components,
// route handlers and 'use server' modules are not client code.

/** Hooks that show pending, busy or optimistic state before they await the work they are given. */
export const FEEDBACK_OWNER_HOOKS: Readonly<Record<string, string>> = {
  useServerAction: 'counts the call as pending before it awaits the wrapped action',
  usePendingTask: 'useServerAction over an arbitrary task',
  useBusyIds: 'marks the id busy before it awaits the task',
  useBatchProgress: 'adds the progress rows before the first worker runs',
  useOptimisticRun: 'applies the calendar change and the progress banner before execute',
  useCalendarMutations: 'returns the calendar useOptimisticRun runner',
  useOptimisticList: 'insert, update and remove show the change before the caller awaits',
  useTimeAccountForm: 'binds the form submit to useServerAction',
};

/** The FEEDBACK_OWNER_HOOKS hooks that show the result itself before the answer; the others show it pending. */
export const OPTIMISTIC_OWNER_HOOKS: ReadonlySet<string> = new Set([
  'useOptimisticRun',
  'useCalendarMutations',
  'useOptimisticList',
]);

/** A setter of a pending flag, called with `true`: `setIsSaving`, `setIsBatchWorking`. */
export const PENDING_FLAG_SETTER = /^set\w*(Pending|Busy|ing)\w*$/;

/** A setter of the pending subject, called with a value: `setEndingId(id)`, `setPendingAction(kind)`. */
export const PENDING_SUBJECT_SETTER = /^set\w*(Pending|Busy|ing)\w*(Id|Ids|Key|Action|State|Draft)$/;

const MODULE_EXTENSIONS = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

function resolveModule(importer: string, specifier: string): string | null {
  const base = specifier.startsWith('@/')
    ? resolve(repositoryRoot, specifier.slice(2))
    : specifier.startsWith('.')
      ? resolve(repositoryRoot, dirname(importer), specifier)
      : null;
  if (base === null) return null;
  const file = relative(repositoryRoot, base).replaceAll('\\', '/');
  const candidates = MODULE_EXTENSIONS.map((extension) => `${file}${extension}`);
  return (
    candidates.find((path) => parsedSources.has(path) || existsSync(resolve(repositoryRoot, path))) ?? null
  );
}

/** Parsed sources by file; a scan's probes plant fixture modules here. */
export const parsedSources = new Map<string, ts.SourceFile>();

export function sourceOf(file: string): ts.SourceFile {
  const cached = parsedSources.get(file);
  if (cached) return cached;
  const source = parseProductSource(file);
  parsedSources.set(file, source);
  return source;
}

function directive(source: ts.SourceFile): string | null {
  for (const statement of source.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) return null;
    const text = statement.expression.text;
    if (text === 'use client' || text === 'use server') return text;
  }
  return null;
}

export type ModuleImport = { local: string; imported: string; module: string };

/** The file's imports of product modules; type-only imports only when `withTypes`. */
export function moduleImports(file: string, withTypes = false): ModuleImport[] {
  const imports: ModuleImport[] = [];
  for (const statement of sourceOf(file).statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const clause = statement.importClause;
    if (!clause || (clause.isTypeOnly && !withTypes)) continue;
    const resolved = resolveModule(file, statement.moduleSpecifier.text);
    if (resolved === null) continue;
    if (clause.name) imports.push({ local: clause.name.text, imported: 'default', module: resolved });
    const bindings = clause.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      if (element.isTypeOnly && !withTypes) continue;
      imports.push({
        local: element.name.text,
        imported: (element.propertyName ?? element.name).text,
        module: resolved,
      });
    }
  }
  return imports;
}

/** The tags that a `lazyDialog` declaration gives its dialog: `<lazyForm.Dialog>`, or `<Form>` for `{ Dialog: Form }`. */
function lazyDialogTags(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [`${name.text}.Dialog`];
  return name.elements.flatMap((element) =>
    ts.isBindingElement(element) &&
    element.propertyName?.getText() === 'Dialog' &&
    ts.isIdentifier(element.name)
      ? [element.name.text]
      : [],
  );
}

/** `const lazyFormDialog = lazyDialog(() => import('./form-dialog')...)`: the module behind each lazy dialog's tag. */
function downloadedModules(file: string): Map<string, string> {
  const downloads = new Map<string, string>();
  for (const statement of sourceOf(file).statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (!initializer) continue;
      const visit = (node: ts.Node): void => {
        const [specifier] = ts.isCallExpression(node) ? node.arguments : [];
        if (
          ts.isCallExpression(node) &&
          node.expression.kind === ts.SyntaxKind.ImportKeyword &&
          specifier &&
          ts.isStringLiteral(specifier)
        ) {
          const target = resolveModule(file, specifier.text);
          if (target !== null) for (const tag of lazyDialogTags(name)) downloads.set(tag, target);
        }
        ts.forEachChild(node, visit);
      };
      visit(initializer);
    }
  }
  return downloads;
}

/** The module of a JSX tag; `<lazyFormDialog.Dialog>` is the module that the lazy dialog downloads. */
export function componentModule(
  tag: string,
  { file, imports }: { file: string; imports: ReadonlyMap<string, string> },
): string {
  const [name = tag] = tag.split('.');
  const declaredIn = imports.get(name) ?? file;
  return downloadedModules(declaredIn).get(tag) ?? declaredIn;
}

/** 'use client' modules and the directive-free product modules they reach. */
export function findClientModules(): string[] {
  const sources = new Set(listProductSources());
  const queue = [...sources].filter((file) => directive(sourceOf(file)) === 'use client');
  const client = new Set(queue);
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    for (const { module } of moduleImports(file)) {
      if (client.has(module) || !sources.has(module) || directive(sourceOf(module)) !== null) continue;
      client.add(module);
      queue.push(module);
    }
  }
  return [...client].sort();
}

export function isCallee(node: ts.Node): boolean {
  return ts.isCallExpression(node.parent) && node.parent.expression === node;
}

export function isImmediatelyInvoked(fn: ts.Node): boolean {
  let current = fn;
  while (ts.isParenthesizedExpression(current.parent)) current = current.parent;
  return isCallee(current);
}

/** The file's imports of Server Actions by local name. */
export function actionImports(file: string): Map<string, ModuleImport> {
  return new Map(
    moduleImports(file)
      .filter(({ module }) => directive(sourceOf(module)) === 'use server')
      .map((entry) => [entry.local, entry]),
  );
}

/** What a write shows in its first frame: the result itself, or a pending state until the answer. */
export type Feedback = 'optimistic' | 'pending';

/** The stronger of two findings on one path: an optimistic change anywhere on it makes the path optimistic. */
export function stronger(a: Feedback | null, b: Feedback | null): Feedback | null {
  return a === 'optimistic' || b === 'optimistic' ? 'optimistic' : (a ?? b);
}

/**
 * The feedback over alternative paths, each extending `found`. A write is
 * optimistic only when every path is: one pending or unacknowledged path
 * keeps an acknowledged write pending. With no acknowledged path it stays
 * null (the first-frame test asks that some path acknowledges the write).
 */
export function acrossPaths(
  found: Feedback | null,
  alternatives: readonly (Feedback | null)[],
): Feedback | null {
  if (alternatives.length === 0) return found;
  const paths = alternatives.map((alternative) => stronger(found, alternative));
  if (paths.every((path) => path === 'optimistic')) return 'optimistic';
  return paths.some((path) => path !== null) ? 'pending' : null;
}

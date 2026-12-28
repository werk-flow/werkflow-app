// check:changed scans {app,lib}/**/*.{ts,tsx}
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { memoizeRequestRead, withReadRequest } from './read-request-cache';

test('a provided value answers its own arguments in its own GET only, and never replaces a value', async () => {
  const read = memoizeRequestRead(
    async (organization: string, day: string) => `read ${organization} ${day}`,
    {
      outsideRequest: 'fresh',
    },
  );
  const inGet = <Result>(run: () => Promise<Result>) =>
    withReadRequest(new Request('http://localhost/api/attention-counts'), run);

  await inGet(async () => {
    read.provide('provided', 'A', '2026-11-08');
    expect(await read('A', '2026-11-08')).toBe('provided');
    expect(await read('B', '2026-11-08')).toBe('read B 2026-11-08');
    expect(await read('A', '2026-11-09')).toBe('read A 2026-11-09');
    read.provide('second', 'A', '2026-11-08');
    read.provide('second', 'B', '2026-11-08');
    expect(await read('A', '2026-11-08')).toBe('provided');
    expect(await read('B', '2026-11-08')).toBe('read B 2026-11-08');
  });
  expect(await inGet(() => read('A', '2026-11-08'))).toBe('read A 2026-11-08');

  // Outside a GET every read stays fresh, so an action sees its own writes.
  read.provide('provided', 'A', '2026-11-08');
  expect(await read('A', '2026-11-08')).toBe('read A 2026-11-08');
  expect(await inGet(() => read('A', '2026-11-08'))).toBe('read A 2026-11-08');
});

// Security Tier 2: widening an authorization snapshot's lifetime needs review.
const root = resolve(import.meta.dir, '../..');

function bindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) => (ts.isBindingElement(element) ? bindingNames(element.name) : []));
}

function expectReviewedGetScope(source: string): void {
  const file = ts.createSourceFile('route.ts', source, ts.ScriptTarget.Latest, true);
  const getters = file.statements
    .filter(ts.isFunctionDeclaration)
    .filter(
      (node) =>
        node.name?.text === 'GET' &&
        node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) &&
        node.modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword),
    );
  expect(getters).toHaveLength(1);
  const getter = getters[0];
  if (!getter) throw new Error('A read scope needs an exported async GET.');
  expect([1, 2]).toContain(getter.parameters.length);
  expect(getter.asteriskToken).toBeUndefined();
  expect(getter.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)).toBe(false);
  const [request, context] = getter.parameters;
  if (!request) throw new Error('GET needs request: Request as its first parameter.');
  expect(request.name.getText(file)).toBe('request');
  expect(request.type?.getText(file)).toBe('Request');
  for (const parameter of [request, ...(context ? [context] : [])]) {
    expect(parameter.dotDotDotToken).toBeUndefined();
    expect(parameter.questionToken).toBeUndefined();
    expect(parameter.initializer).toBeUndefined();
    expect(parameter.type).toBeDefined();
  }
  const exportedNames = file.statements.flatMap((node) => {
    if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause))
      return node.exportClause.elements.map((element) => element.name.text);
    if (
      !ts.canHaveModifiers(node) ||
      !ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    )
      return [];
    if (ts.isFunctionDeclaration(node)) return node.name ? [node.name.text] : [];
    if (ts.isVariableStatement(node))
      return node.declarationList.declarations.flatMap((declaration) => bindingNames(declaration.name));
    return [];
  });
  expect(exportedNames.filter((name) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(name))).toEqual([]);
}

test('read-request scopes stay confined to the reviewed GET handlers and identity readers', () => {
  const scopeOwners: string[] = [];
  const readerOwners: string[] = [];
  for (const relative of new Bun.Glob('{app,lib}/**/*.{ts,tsx}').scanSync({ cwd: root })) {
    const path = relative.replaceAll('\\', '/');
    if (path.includes('/fixtures/') || path.endsWith('.test.ts') || path === 'lib/data/read-request-cache.ts')
      continue;
    const source = readFileSync(resolve(root, path), 'utf8');
    if (/withReadRequest\s*\(/.test(source)) {
      scopeOwners.push(path);
      expectReviewedGetScope(source);
    }
    if (/memoizeRequestRead\s*\(/.test(source)) {
      readerOwners.push(path);
      if (path === 'lib/inventory/job-material-read.ts') {
        expect(source.match(/^.*memoizeRequestRead\s*\(.*$/gm)).toEqual([
          'const materialForJob = memoizeRequestRead(loadJobMaterial);',
        ]);
        continue;
      }
      const names = [...source.matchAll(/export const (\w+) = memoizeRequestRead\(/g)].map(
        (match) => match[1],
      );
      expect(names).toEqual(
        path === 'lib/data/cached.ts'
          ? ['getCachedPrestartMemberships']
          : path === 'lib/jobs/job-access-reads.ts'
            ? ['readOrganizationJob', 'readJobAssignmentOfUser']
            : path === 'lib/vacation/server.ts'
              ? ['readOpenAbsences']
              : ['loadResponsibilityRuntimeState'],
      );
      if (path === 'lib/responsibilities/server.ts' || path === 'lib/vacation/server.ts')
        expect(source).toContain("{ outsideRequest: 'fresh' }");
    }
  }
  expect(scopeOwners.sort()).toEqual([
    'app/api/angebote/vorschau/route.ts',
    'app/api/attention-counts/route.ts',
    'app/api/automationen/[caseId]/pdf/route.ts',
    'app/api/background-read/route.ts',
    'app/api/calendar-board/route.ts',
    'app/api/calendar-window/route.ts',
    'app/api/customer-page/route.ts',
    'app/api/field-sync/v1/clock/route.ts',
    'app/api/field-sync/v1/jobs/[jobId]/artifacts/[artifactId]/route.ts',
    'app/api/field-sync/v1/jobs/[jobId]/documents/route.ts',
    'app/api/field-sync/v1/jobs/[jobId]/route.ts',
    'app/api/field-sync/v1/material/recent/route.ts',
    'app/api/field-sync/v1/material/search/route.ts',
    'app/api/field-sync/v1/me/route.ts',
    'app/api/field-sync/v1/time/route.ts',
    'app/api/field-sync/v1/uploads/[documentId]/route.ts',
    'app/api/musterrechnung/route.ts',
    'app/api/rechnungen/vorschau/route.ts',
    'app/api/time-tracking-state/route.ts',
  ]);
  expect(readerOwners.sort()).toEqual([
    'lib/data/cached.ts',
    'lib/inventory/job-material-read.ts',
    'lib/jobs/job-access-reads.ts',
    'lib/responsibilities/server.ts',
    // Request data, not an authorization snapshot: both callers authorize before they read.
    'lib/vacation/server.ts',
  ]);
});

test('read scopes accept only a required request: Request and optional route-context parameter', () => {
  const get =
    'export async function GET(request: Request) { return withReadRequest(request, async () => null); }';
  const dynamicGet =
    'export async function GET(request: Request, route: { params: Promise<{ jobId: string }> }) { return withReadRequest(request, async () => null); }';
  expect(() => expectReviewedGetScope(get)).not.toThrow();
  expect(() => expectReviewedGetScope(dynamicGet)).not.toThrow();
  expect(() =>
    expectReviewedGetScope(
      get +
        'export async function POST(request: Request) { return withReadRequest(request, async () => null); }',
    ),
  ).toThrow();
  expect(() => expectReviewedGetScope(get + 'const write = () => null; export { write as POST };')).toThrow();
  expect(() => expectReviewedGetScope(get + 'export const PATCH = () => null;')).toThrow();
  for (const binding of ['{ write: POST }', '{ nested: { write: PUT } }', '[PATCH]', '{ ...DELETE }'])
    expect(() => expectReviewedGetScope(get + `export const ${binding} = handlers;`)).toThrow();
  expect(() => expectReviewedGetScope(get.replace('request: Request', 'caller: Request'))).toThrow();
  expect(() => expectReviewedGetScope(get.replace('request: Request', 'request: OtherRequest'))).toThrow();
  expect(() => expectReviewedGetScope(dynamicGet.replace('route: {', 'extra: string, route: {'))).toThrow();
});

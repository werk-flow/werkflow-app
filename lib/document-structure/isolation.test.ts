// Rule test: the structure probe stays offline and starts only its listed
// binaries. It reads customer documents on the owner's machine, so a network
// call or another process could carry their text away.
import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import { dirname, relative, resolve } from 'node:path';
import { repositoryRoot } from '../conventions/product-sources';
import { repositorySources, resolveModuleFile } from '../conventions/module-imports';
import { runBinary } from './binaries';

const ENTRY = 'scripts/migration/structure-probe.ts';
const SPAWNING_MODULE = 'lib/document-structure/binaries.ts';
const ALLOWED_BUILTINS = new Set(['node:fs', 'node:path', 'node:os', 'node:util']);

/** Runtime import specifiers of a module; type-only imports are erased and skipped. */
function runtimeSpecifiers(source: string): string[] {
  const file = ts.createSourceFile('probe.ts', source, ts.ScriptTarget.Latest);
  return file.statements.flatMap((statement) => {
    if (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly !== true)
      return ts.isStringLiteral(statement.moduleSpecifier) ? [statement.moduleSpecifier.text] : [];
    if (ts.isExportDeclaration(statement) && !statement.isTypeOnly && statement.moduleSpecifier !== undefined)
      return ts.isStringLiteral(statement.moduleSpecifier) ? [statement.moduleSpecifier.text] : [];
    return [];
  });
}

/** Every module the probe runs, with its builtin and package imports. */
function probeGraph(): Map<string, { source: string; external: string[] }> {
  const graph = new Map<string, { source: string; external: string[] }>();
  const queue = [ENTRY];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    if (graph.has(file)) continue;
    const source = repositorySources(file);
    if (source === null) throw new Error(`missing module ${file}`);
    const external: string[] = [];
    for (const specifier of runtimeSpecifiers(source)) {
      let resolved = resolveModuleFile(file, specifier, repositorySources);
      if (resolved === null && specifier.startsWith('@werkflow/')) {
        const exported = relative(
          repositoryRoot,
          Bun.resolveSync(specifier, resolve(repositoryRoot, dirname(file))),
        );
        if (exported.startsWith('packages/')) resolved = exported;
      }
      if (resolved === null) external.push(specifier);
      else queue.push(resolved);
    }
    graph.set(file, { source, external });
  }
  return graph;
}

describe('structure probe isolation', () => {
  const graph = probeGraph();

  test('the probe imports only file, path, OS and argument builtins, and child_process in its spawn wrapper', () => {
    expect(graph.has('scripts/migration/structure-probe-self-test.ts')).toBe(true);
    expect(graph.has('packages/domain/src/berlin.ts')).toBe(true);
    const offending = [...graph].flatMap(([file, { external }]) =>
      external
        .filter((specifier) => !ALLOWED_BUILTINS.has(specifier))
        .filter((specifier) => !(file === SPAWNING_MODULE && specifier === 'node:child_process'))
        .map((specifier) => `${file}: ${specifier}`),
    );
    expect(offending).toEqual([]);
  });

  test('no probe module reaches the network, loads code at runtime or starts a process itself', () => {
    const forbidden =
      /\bfetch\s*\(|WebSocket|XMLHttpRequest|\bBun\.|\brequire\s*\(|\bimport\s*\(|\beval\s*\(|process\.binding/;
    const spawning = /(?<![.\w])(?:spawn(?:Sync)?|exec(?:File)?(?:Sync)?)\s*\(/;
    const offending = [...graph].filter(
      ([file, { source }]) => forbidden.test(source) || (file !== SPAWNING_MODULE && spawning.test(source)),
    );
    expect(offending.map(([file]) => file)).toEqual([]);
  });

  test('the spawn wrapper refuses every binary that is not on its exact list', () => {
    for (const name of [
      'sh',
      'curl',
      '/usr/bin/pdftotext',
      './tesseract',
      'pdftotext ',
      'tesseract;id',
      'PDFTOTEXT',
    ])
      expect(() => runBinary(name, [])).toThrow('structure probe: binary not on the allow-list');
  });
});

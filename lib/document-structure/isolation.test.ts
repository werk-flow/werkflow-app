// Rule test: the structure probe stays offline and starts only its listed
// binaries. It reads customer documents on the owner's machine, so a network
// call or another process could carry their text away.
// check:changed scans lib/{document-structure,export-profile}/*.ts lib/testing/fixtures/{document-structure,pdf-writer}.ts
import { describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { delimiter, join, relative } from 'node:path';
import ts from 'typescript';
import { repositorySources, resolveModuleFile } from '../conventions/module-imports';
import { temporaryDirectory } from '../testing/temporary-directory';
import { runBinary } from './binaries';

const ENTRY = 'scripts/migration/structure-probe.ts';
const SPAWNING_MODULE = 'lib/document-structure/binaries.ts';
const SELF_TEST = 'scripts/migration/structure-probe-self-test.ts';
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
      const resolved = resolveModuleFile(file, specifier, repositorySources);
      if (resolved === null) external.push(specifier);
      else queue.push(resolved);
    }
    graph.set(file, { source, external });
  }
  return graph;
}

const NON_IMAGEMAGICK = new Set(['pdftotext', 'pdftoppm', 'tesseract']);

/** Every runBinary call: its binary when a string literal, and whether its arguments start with `...MEMORY_ONLY`. */
function binaryCalls(source: string): { text: string; binary: string | null; startsMemoryOnly: boolean }[] {
  const file = ts.createSourceFile('probe.ts', source, ts.ScriptTarget.Latest, true);
  const calls: { text: string; binary: string | null; startsMemoryOnly: boolean }[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'runBinary'
    ) {
      const [binary, args] = node.arguments;
      const first = args && ts.isArrayLiteralExpression(args) ? args.elements[0] : undefined;
      calls.push({
        text: node.getText(file),
        binary: binary && ts.isStringLiteral(binary) ? binary.text : null,
        startsMemoryOnly:
          first !== undefined &&
          ts.isSpreadElement(first) &&
          ts.isIdentifier(first.expression) &&
          first.expression.text === 'MEMORY_ONLY',
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return calls;
}

describe('structure probe isolation', () => {
  const graph = probeGraph();

  test('the probe imports only file, path, OS and argument builtins, and child_process in its spawn wrapper', () => {
    expect(graph.has(SELF_TEST)).toBe(true);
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

  test('every ImageMagick call on a document page forbids a disk or mapped pixel cache', () => {
    const extract = graph.get('lib/document-structure/extract.ts')?.source ?? '';
    expect(extract).toContain("const MEMORY_ONLY = ['-limit', 'disk', '0', '-limit', 'map', '0'] as const;");
    // Each runBinary call names a non-ImageMagick binary literally, or its arguments start with
    // the memory-only limits, whatever the binary's binding is called.
    // The self-test only renders the synthetic photos it makes itself, never a document page.
    const pageModules = [...graph].filter(([file]) => file !== SELF_TEST);
    const unlimited = pageModules.flatMap(([file, { source }]) =>
      binaryCalls(source)
        .filter(({ binary, startsMemoryOnly }) => !(NON_IMAGEMAGICK.has(binary ?? '') || startsMemoryOnly))
        .map(({ text }) => `${file}: ${text}`),
    );
    expect(unlimited).toEqual([]);
    expect(binaryCalls(extract).filter(({ startsMemoryOnly }) => startsMemoryOnly)).toHaveLength(1);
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

// Stand-ins for ImageMagick. The honest one fails when its temporary folder
// is /proc, as the real one does when it cannot write its copy there, leaves
// a file in the folder it is given and reports where that folder is. The stand-ins sit on
// PATH through a relative entry, which must still find them from that folder.
const HONEST_STUB = `#!/bin/sh
[ "$MAGICK_TEMPORARY_PATH" = /proc ] && exit 1
[ -n "$MAGICK_TEMPORARY_PATH" ] && : > "$MAGICK_TEMPORARY_PATH/magick-copy"
printf '%s\\n' "$MAGICK_TEMPORARY_PATH" "$TMPDIR" "$(pwd -P)" "$(stat -c %a .)"
`;

// Passes the check of its temporary folder, then fails a page as ImageMagick
// does when the page outgrows its memory, its message quoting a made-up name.
const FAILING_STUB = HONEST_STUB.replace(
  '#!/bin/sh\n',
  `#!/bin/sh
case "$*" in *jpeg:-*) echo "magick: cache resources exhausted \\\`Erika Musterfrau' @ error/cache.c/OpenPixelCache/3996." >&2; exit 1;; esac
`,
);

function withStubImageMagick(body: (stub: string) => string, run: (stub: string) => void) {
  const stub = temporaryDirectory('structure-probe-stub-');
  for (const name of ['magick', 'convert']) {
    writeFileSync(join(stub, name), body(stub));
    chmodSync(join(stub, name), 0o755);
  }
  const path = process.env.PATH;
  process.env.PATH = `${relative(process.cwd(), stub)}${delimiter}${path ?? ''}`;
  try {
    run(stub);
  } finally {
    process.env.PATH = path;
  }
}

const hasTmpfsDevShm = (() => {
  try {
    if (statfsSync('/dev/shm').type !== 0x01021994) return false;
    rmSync(mkdtempSync('/dev/shm/werkflow-probe-test-'), { recursive: true });
    return true;
  } catch {
    return false;
  }
})();

if (hasTmpfsDevShm) {
  test('every ImageMagick call gets a fresh private folder on /dev/shm as its temporary folder and working directory, removed after the call', () => {
    withStubImageMagick(
      () => HONEST_STUB,
      () => {
        const folders = ['magick', 'convert', 'magick'].map((name) => {
          const result = runBinary(name, ['png:-', 'png:-'], Buffer.from('page'));
          if (!result.ok) throw new Error(`${name} failed (exit ${result.exitCode ?? '?'})`);
          const [temporary = '', tmpdir, workingDirectory, mode] = result.stdout.toString('utf8').split('\n');
          expect(temporary).toStartWith('/dev/shm/werkflow-probe-');
          expect([tmpdir, workingDirectory, mode]).toEqual([temporary, temporary, '700']);
          expect(existsSync(temporary)).toBe(false);
          return temporary;
        });
        expect(new Set(folders).size).toBe(3);
      },
    );
  });

  test('a failing ImageMagick call yields only the class of its error, never its message', () => {
    withStubImageMagick(
      () => FAILING_STUB,
      () => {
        const result = runBinary('magick', ['jpeg:-', 'png:-'], Buffer.from('page'));
        expect(result).toEqual({ ok: false, exitCode: 1, failure: 'resource limit' });
        expect(JSON.stringify(result)).not.toContain('Musterfrau');
      },
    );
  });

  // One ignores its temporary folder altogether, as with a policy.xml
  // temporary-path; one fails only when it starts in /proc, as one whose
  // configuration path is relative to where it starts; one is killed before
  // it can refuse /proc, as when the folder for that run cannot be made.
  for (const [writesElsewhere, failing] of [
    ['always', ''],
    ['unless it starts in /proc', '[ "$(pwd -P)" = /proc ] && exit 1\n'],
    ['and dies instead of refusing /proc', '[ "$MAGICK_TEMPORARY_PATH" = /proc ] && kill -9 $$\n'],
  ])
    test(`an ImageMagick that writes its temporary copy elsewhere ${writesElsewhere} never gets a page`, () => {
      withStubImageMagick(
        (stub) => `#!/bin/sh\n${failing}printf '%s\\n' "$*" >> '${join(stub, 'calls.log')}'\n`,
        (stub) => {
          expect(runBinary('magick', ['jpeg:-', 'png:-'], Buffer.from('page'))).toEqual({
            ok: false,
            exitCode: null,
          });
          expect(readFileSync(join(stub, 'calls.log'), 'utf8')).not.toContain('jpeg:-');
        },
      );
    });
} else {
  // Without a tmpfs /dev/shm the calls above cannot succeed; this host proves the refusal instead.
  test('without a tmpfs /dev/shm no ImageMagick call starts', () => {
    withStubImageMagick(
      () => HONEST_STUB,
      () =>
        expect(runBinary('magick', ['png:-', 'png:-'], Buffer.from('page'))).toEqual({
          ok: false,
          exitCode: null,
        }),
    );
  });
}

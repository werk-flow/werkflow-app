import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from '@/lib/zod';
import { listProductSources, repositoryRoot } from './product-sources';

// Tier 1 and 2 for Zod's eval probe (AGENTS.md "3. Security"). The content
// security policy has no 'unsafe-eval'. Zod 4 probes `Function("")` when the
// first object schema is built, and in the browser every page load then
// reported one `eval` violation to /api/csp-report. The contracts package's
// zod-members.ts sets `jitless` before any schema exists, which holds only while
// every schema module imports `z` from lib/zod.ts or, in a package, from the
// package's zod.ts.

const ENTRY = 'lib/zod.ts';
const MEMBERS = 'packages/contracts/src/zod-members.ts';
const NAMESPACES = new Set([ENTRY, 'packages/contracts/src/zod.ts']);
const MEMBERS_SPECIFIER = /['"][^'"]*\/zod-members(?:\.ts)?['"]/;
const ZOD_SPECIFIER = /\bfrom\s+['"]zod(?:\/[^'"]*)?['"]|\bimport\s*\(\s*['"]zod(?:\/[^'"]*)?['"]\s*\)/;

/** How many times the `Function` constructor runs while a schema from `entry` is built and used. */
function functionConstructorCalls(entry: string): number {
  const script = `
    let calls = 0;
    const Original = globalThis.Function;
    globalThis.Function = new Proxy(Original, {
      construct(target, args, newTarget) { calls += 1; return Reflect.construct(target, args, newTarget); },
      apply(target, self, args) { calls += 1; return Reflect.apply(target, self, args); },
    });
    const { z } = await import(${JSON.stringify(entry)});
    const schema = z.object({ name: z.string(), tags: z.array(z.object({ id: z.number() })) });
    schema.parse({ name: 'Heizung', tags: [{ id: 1 }] });
    schema.safeParse({ name: 1 });
    console.log(String(calls));
  `;
  const result = Bun.spawnSync([process.execPath, '-e', script], { cwd: repositoryRoot });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  return Number(result.stdout.toString().trim());
}

describe('Zod entry point', () => {
  test('product code imports Zod only through lib/zod.ts', () => {
    const offenders = listProductSources().filter(
      (file) => file !== MEMBERS && ZOD_SPECIFIER.test(readFileSync(resolve(repositoryRoot, file), 'utf8')),
    );
    expect(offenders, "Import `z` from '@/lib/zod' so jitless is set before the schema is built.").toEqual(
      [],
    );
  });

  // `import * as z` of the members module let the bundler take only the members a schema module
  // used, which split Zod's coerce, iso and compat out of the Zod chunk: the field cold start loaded
  // more scripts (lab.field.cold-start, werk-flow/werkflow-planning#693).
  test('only the two namespace modules import the members module', () => {
    const offenders = listProductSources().filter(
      (file) =>
        !NAMESPACES.has(file) && MEMBERS_SPECIFIER.test(readFileSync(resolve(repositoryRoot, file), 'utf8')),
    );
    expect(offenders, "Import `{ z }` from '@/lib/zod', in a package from './zod'.").toEqual([]);
  });

  test('building and parsing a schema through the entry point never calls the Function constructor', () => {
    expect(functionConstructorCalls(resolve(repositoryRoot, ENTRY))).toBe(0);
  });

  test('the namespace names its members, so the bundle drops the locales and the JSON Schema conversion', () => {
    for (const member of ['locales', 'toJSONSchema', 'fromJSONSchema']) expect(z).not.toHaveProperty(member);
  });

  test('the probe detection works: plain Zod calls the Function constructor', () => {
    expect(functionConstructorCalls('zod')).toBeGreaterThan(0);
  });
});

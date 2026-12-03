import { expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

// Rule test: Tier 1 prevention of a workspace package that reaches the web app, another package by
// path, the Next.js server or a Supabase client, which the phone app cannot load (decision 0013).
const eslint = createProbeLinter();
const ruleId = 'package/boundary';
const PACKAGE_FILE = 'packages/contracts/src/probe.ts';

async function boundaryFindings(source: string, filePath: string = PACKAGE_FILE): Promise<string[]> {
  const results = await eslint.lintText(source, { filePath });
  return results
    .flatMap((result) => result.messages)
    .filter((message) => message.ruleId === ruleId || message.ruleId?.includes('no-restricted-disable'))
    .map((message) => message.message);
}

test('a package that imports from the app fails, by alias or by a path out of its folder', async () => {
  for (const source of [
    "import { z } from '@/lib/zod';",
    "import type { ActionContext } from '@/lib/org/action-context';",
    "export { uuidSchema } from '@/lib/validation/uuid';",
    "export * from '@/lib/field-sync/operations';",
    "const operations = await import('@/lib/field-sync/operations');",
    "type Result = import('@/lib/field-sync/operations').FieldSyncOperationResult;",
    "import { z } from '../../../lib/zod';",
    "import type { Database } from '../../database-types/database.types';",
    "import '../../../apps/mobile/app/index';",
    'const zod = await import(`@/lib/zod`);',
    "import { z } from '/repository/lib/zod';",
  ])
    expect(await boundaryFindings(source), source).toHaveLength(1);
});

test('a package import the rule cannot read fails, since it could name any module', async () => {
  for (const source of [
    'const load = (name: string) => import(name);',
    'const load = (name: string) => import(`@/lib/${name}`);',
    "import { createRequire } from 'node:module';",
    "import * as nodeModule from 'node:module'; nodeModule.createRequire('/');",
    "const { createRequire } = await import('module');",
    "const load = (name: string) => require('@/lib/' + name);",
  ])
    expect(await boundaryFindings(source), source).toHaveLength(1);
});

test('the boundary holds every source extension a package can hold', async () => {
  for (const extension of ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'])
    expect(
      await boundaryFindings("import 'server-only';", `packages/contracts/src/probe.${extension}`),
      extension,
    ).toHaveLength(1);
});

test('a package that imports server-only, a Next.js module or a Supabase client fails', async () => {
  for (const source of [
    "import 'server-only';",
    "import { headers } from 'next/headers';",
    "import type { NextRequest } from 'next/server';",
    "import { createClient } from '@supabase/supabase-js';",
    "import { createServerClient } from '@supabase/ssr';",
    "module.require('next/headers');",
  ])
    expect(await boundaryFindings(source), source).toHaveLength(1);
});

test('an inline disable cannot switch the boundary off', async () => {
  const findings = await boundaryFindings(
    "// eslint-disable-next-line package/boundary -- probe\nimport 'server-only';",
  );
  expect(findings.length).toBeGreaterThan(0);
});

test('a package imports its own modules, another package by name and a library', async () => {
  for (const source of [
    "import { INVALID } from './outcomes';",
    "import { INVALID } from './nested/../outcomes';",
    "import type { Database } from '@werkflow/database-types';",
    "import { config } from 'zod';",
  ])
    expect(await boundaryFindings(source), source).toEqual([]);
});

test('the boundary holds packages only: the app keeps its own imports', async () => {
  expect(await boundaryFindings("import 'server-only';", 'lib/field-sync/probe.ts')).toEqual([]);
  expect(await boundaryFindings("import { z } from '@/lib/zod';", 'app/api/probe/route.ts')).toEqual([]);
});

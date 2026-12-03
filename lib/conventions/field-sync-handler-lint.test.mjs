import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';
import { temporaryDirectory } from '../testing/temporary-directory';

// Rule test: Tier 2 keeps field-sync adapters over domain cores, independent of Server Actions.
const eslint = createProbeLinter();
const ruleId = 'field-sync/core-only';
const handler = 'app/api/field-sync/v1/probe/route.ts';

async function findings(source, filePath = handler) {
  const results = await eslint.lintText(source, { filePath });
  return results.flatMap((result) => result.messages).filter((message) => message.ruleId === ruleId);
}

test('field-sync files refuse Supabase imports through aliases, packages and relative paths', async () => {
  for (const source of [
    "import { createAdminClient } from '@/lib/supabase/admin';",
    "import { createClient } from '@supabase/supabase-js';",
    "import { createServerClient } from '@supabase/ssr';",
    "import { createAdminClient } from '../../../../../lib/supabase/admin';",
    "export { createAdminClient } from '@/lib/supabase/admin';",
    "export * from '@/lib/supabase/server';",
    "const client = await import('@/lib/supabase/admin');",
    "const client = require('@supabase/supabase-js');",
    'const client = await import(`@/lib/supabase/admin`);',
    'const client = require(`@supabase/supabase-js`);',
  ]) {
    expect(await findings(source), source).toHaveLength(1);
  }
  expect(await findings("import '@/lib/supabase/admin';", 'app/api/field-sync/adapter.ts')).toHaveLength(1);
});

test('field-sync files refuse use-server modules by their directive, not their filename', async () => {
  const folder = temporaryDirectory('field-sync-handler-');
  const fixturePath = join(folder, 'ordinary-name.ts');
  writeFileSync(
    fixturePath,
    `// before the directive\n"use strict";\n'use server';\nexport async function save() {}\n`,
  );
  for (const source of [
    "import { save } from '@/lib/requests/actions';",
    "import { save } from '../../../../../lib/requests/actions';",
    `import { save } from '${fixturePath}';`,
    `export * from '${fixturePath}';`,
    `const actions = await import('${fixturePath}');`,
    "const actions = await import(`@/lib/requests/actions`);",
  ]) {
    expect(await findings(source), source).toHaveLength(1);
  }
});

test('current field-sync handlers and domain-core imports pass unchanged', async () => {
  for (const path of ['operations', 'today']) {
    const file = `app/api/field-sync/v1/${path}/route.ts`;
    expect(await findings(readFileSync(file, 'utf8'), file)).toEqual([]);
  }
  expect(await findings("import { runFieldSyncOperations } from '@/lib/field-sync/operations';")).toEqual([]);
});

test('a nested use-server directive or a quoted mention does not make a module a Server Action', async () => {
  const fixturePath = join(temporaryDirectory('field-sync-core-'), 'core.ts');
  writeFileSync(fixturePath, `// 'use server'\nexport function core() { 'use server'; return 1; }`);
  expect(await findings(`import { core } from '${fixturePath}';`)).toEqual([]);
});

test('ordinary route handlers keep their Supabase and Server Action import rules', async () => {
  expect(await findings("import '@/lib/supabase/admin';", 'app/api/other/route.ts')).toEqual([]);
  expect(await findings("import '@/lib/requests/actions';", 'app/api/other/route.ts')).toEqual([]);
});

// Unit test: the import scan the unit read guard trusts reads code only, scripts with a shebang included.
import { expect, test } from 'bun:test';
import { codeImportedFiles } from './module-specifier';

test('a script with a shebang yields the files its code imports, not those a string spells', () => {
  const text = "#!/usr/bin/env bun\nimport { run } from './run';\nconst note = \"import './spelled'\";\n";
  const files = codeImportedFiles('scripts/ci/cli.ts', text);
  expect(files).toContain('scripts/ci/run.ts');
  expect(files.some((file) => file.startsWith('scripts/ci/spelled'))).toBe(false);
});

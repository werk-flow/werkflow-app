import { expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

// Rule test: Tier 2 prevention of fs reads that fail only after Turbopack bundles a Server Action.
const eslint = createProbeLinter();
const ruleId = 'quality/no-import-meta-file-read';

const unsafeReads = [
  `import { readFile } from 'node:fs/promises'; let path = new URL('./a', import.meta.url); path ??= new URL('file:///a'); readFile(path);`,
  `import { readFile } from 'node:fs/promises'; let path = new URL('./a', import.meta.url); path ||= new URL('file:///a'); readFile(path);`,
  `import { readFile } from 'node:fs/promises'; let path = new URL('./a', import.meta.url); if (condition) { path = new URL('file:///a'); } readFile(path);`,
  `import { readFile } from 'node:fs/promises'; let path = new URL('file:///a'); if (condition) { path = new URL('./a', import.meta.url); } readFile(path);`,
  `import { promises as fs } from 'node:fs'; fs.readFile(new URL('./font.ttf', import.meta.url));`,
  `const { promises: fs } = await import('node:fs'); fs.readFile(new URL('./font.ttf', import.meta.url));`,
  `const { readFile: read } = await import('fs/promises'); const path = new URL('./font.ttf', import.meta.url); const alias = path; read(alias);`,
  `const fs = await import('node:fs'); fs['readFileSync'](new URL('./font.ttf', import.meta.url));`,
  `import { readFile } from 'node:fs/promises'; readFile(new URL('./font.ttf', import.meta.url));`,
  `import { readFileSync as read } from 'fs'; const path = new URL('./font.ttf', import.meta.url); read(path);`,
  `import * as fs from 'node:fs'; fs.createReadStream(new URL('./font.ttf', import.meta.url));`,
  `import fs from 'fs'; let path; path = new URL('./font.ttf', import.meta.url); fs.promises.readFile(path);`,
];

for (const filePath of ['app/probe.ts', 'lib/probe.ts', 'components/probe.ts']) {
  test(`bundled fs reads reject import.meta.url at ${filePath}`, async () => {
    for (const source of unsafeReads) {
      const results = await eslint.lintText(source, { filePath });
      expect(
        results.flatMap((result) => result.messages).filter((message) => message.ruleId === ruleId),
      ).toHaveLength(1);
    }
  });
}

test('app-root paths and ordinary URLs remain valid', async () => {
  for (const source of [
    `import { readFile } from 'node:fs/promises'; import { join } from 'node:path'; readFile(join(process.cwd(), 'font.ttf'));`,
    `import { readFileSync } from 'node:fs'; readFileSync(new URL('file:///font.ttf'));`,
  ]) {
    const results = await eslint.lintText(source, { filePath: 'lib/probe.ts' });
    expect(
      results.flatMap((result) => result.messages).filter((message) => message.ruleId === ruleId),
    ).toHaveLength(0);
  }
});

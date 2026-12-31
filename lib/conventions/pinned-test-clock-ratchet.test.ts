// Rule test: existing unpinned test clocks cannot grow, and cleaned files lower their allowance.
// check:changed scans eslint-rules/unpinned-clock-ratchet.json lib/testing/fixtures/**/*.ts tests/**/*.spec.ts
// check:changed scans tests/{audit,golden}/support/**/*.ts
import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';
import allowances from '../../eslint-rules/unpinned-clock-ratchet.json';
import { effectiveLintRules } from './effective-lint-rules';
import { repositoryRoot } from './product-sources';

const eslint = createProbeLinter();
const rule = 'test-hygiene/no-unpinned-clock';

test('every listed file still carries exactly its unpinned-clock allowance', async () => {
  const problems: string[] = [];
  for (const file of Object.keys(allowances)) {
    const path = resolve(repositoryRoot, file);
    if (!existsSync(path)) {
      problems.push(`${file}: file is gone; remove its unpinned-clock allowance.`);
      continue;
    }
    const enabled = effectiveLintRules(await eslint.calculateConfigForFile(file))[rule];
    if (enabled?.[0] !== 2) problems.push(`${file}: the rule does not read this file; remove its allowance.`);
    const [result] = await eslint.lintText(readFileSync(path, 'utf8'), { filePath: file });
    problems.push(
      ...(result?.messages ?? [])
        .filter((message) => message.fatal || message.ruleId === rule)
        .map((message) => `${file}:${message.line}: ${message.message}`),
    );
  }
  expect(problems).toEqual([]);
});

test('a listed file refuses an extra read and requires lowering a cleaned allowance', async () => {
  const entry = Object.entries(allowances)[0];
  expect(entry).toBeDefined();
  if (!entry) throw new Error('Remove the allowance tests when the last existing clock read is fixed.');
  const [filePath, count] = entry;
  const [grown] = await eslint.lintText('Date.now();\n'.repeat(count + 1), { filePath });
  expect(
    grown?.messages.filter((message) => message.ruleId === rule).map((message) => message.messageId),
  ).toEqual(['clock']);
  const [cleaned] = await eslint.lintText('const now = 1000;', { filePath });
  expect(
    cleaned?.messages.filter((message) => message.ruleId === rule).map((message) => message.messageId),
  ).toEqual(['stale']);
});

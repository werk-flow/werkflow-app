import { describe, expect, test } from 'bun:test';

import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

// Planted-violation probes for the type-aware rules of eslint.config.mjs and
// the assertion ban. Each rule must fail its planted violation in product
// code, tests and scripts.

const eslint = createProbeLinter({ typed: true });

async function ruleMessages(ruleId: string, source: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(source, { filePath });
  const fatal = (result?.messages ?? []).filter((message) => message.fatal);
  expect(fatal.map(({ message }) => message)).toEqual([]);
  return (result?.messages ?? [])
    .filter((message) => message.ruleId === ruleId)
    .map(({ message }) => message);
}

const PROBE_PATHS = [
  'lib/typed-lint-probe.ts',
  'lib/typed-lint-probe.test.ts',
  'scripts/typed-lint-probe.ts',
];

describe('type-aware lint rules', () => {
  test('a default does not stand in for a missing member of a union switch', async () => {
    const source =
      "type Kind = 'a' | 'b';\nexport function label(kind: Kind): string {\n  switch (kind) {\n    case 'a': return 'A';\n    default: return '?';\n  }\n}\n";
    for (const filePath of PROBE_PATHS)
      expect(
        await ruleMessages('@typescript-eslint/switch-exhaustiveness-check', source, filePath),
        filePath,
      ).toHaveLength(1);
  });

  test('a floating promise fails', async () => {
    const rule = '@typescript-eslint/no-floating-promises';
    const source =
      'async function load(): Promise<number> {\n  return 1;\n}\nexport function start(): void {\n  load();\n}\n';
    for (const filePath of PROBE_PATHS)
      expect(await ruleMessages(rule, source, filePath), filePath).toHaveLength(1);
  });

  test('a type assertion fails outside the listed files', async () => {
    const rule = '@typescript-eslint/consistent-type-assertions';
    for (const filePath of [
      ...PROBE_PATHS,
      'components/typed-lint-probe.tsx',
      'tests/golden/support/typed-lint-probe.ts',
    ]) {
      expect(
        await ruleMessages(rule, 'export const width = JSON.parse("1") as number;\n', filePath),
      ).toHaveLength(1);
    }
  });

  test('an annotation on an any value fails in product code, tests and scripts', async () => {
    const rule = '@typescript-eslint/no-unsafe-assignment';
    for (const filePath of [
      ...PROBE_PATHS,
      'components/typed-lint-probe.tsx',
      'hooks/typed-lint-probe.ts',
      'app/typed-lint-probe.tsx',
      'lib/testing/typed-lint-probe.ts',
      'tests/golden/support/typed-lint-probe.ts',
      'tests/canary/typed-lint-probe.spec.ts',
    ]) {
      expect(
        await ruleMessages(
          rule,
          'export function width(text: string): number {\n  const value: number = JSON.parse(text);\n  return value;\n}\n',
          filePath,
        ),
      ).toHaveLength(1);
    }
  });
});

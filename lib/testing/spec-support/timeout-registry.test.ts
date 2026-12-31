// Rule test: a browser-test wait above the configured expect timeout is a reviewed registry entry that names its slow operation, and the pin below holds each one.
// check:changed scans tests/golden/support/timeouts.ts
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import {
  CONFIGURED_EXPECT_TIMEOUT_MS,
  MAX_REGISTERED_TIMEOUT_MS,
  TIMEOUT_REGISTRY_MODULE,
} from '../../../eslint-rules/playwright-wait-rules.mjs';

const REPO_ROOT = join(import.meta.dir, '..', '..', '..');

/**
 * The reviewed registry. Adding an entry or rewording a reason changes this
 * pin, so the change shows in review; removing an entry or lowering a value
 * changes it too, which keeps the pin exact. Raising a value fails the
 * comparison with main (publication/shrink-only-lists.ts).
 */
const PINNED_ENTRIES = [
  {
    name: 'DOCUMENT_UPLOAD_TIMEOUT_MS',
    value: 60_000,
    reason:
      'A document upload: the browser sends the bytes to object storage, then the server records the file and the dialog reports it complete. The archived local runs took up to 15 s; the cloud bucket is slower.',
  },
  {
    name: 'TASK_OVERVIEW_READ_TIMEOUT_MS',
    value: 20_000,
    reason:
      'The Aufgaben overview after a navigation: it reads every task, approval and notification source of the person before it marks itself loaded. The archived local runs took up to 7 s, and 4 s at the 95th percentile.',
  },
];

type RegistryEntry = { name: string; value: number | null; reason: string };

function docCommentOf(statement: ts.Statement, source: string): string {
  const ranges = ts.getLeadingCommentRanges(source, statement.getFullStart()) ?? [];
  const last = ranges.at(-1);
  if (!last) return '';
  return source
    .slice(last.pos, last.end)
    .replace(/^\/\*\*|\*\/$/g, '')
    .split('\n')
    .map((line) => line.replace(/^\s*\*\s?/, '').trim())
    .filter(Boolean)
    .join(' ');
}

function numericValue(initializer: ts.Expression | undefined): number | null {
  if (!initializer || !ts.isNumericLiteral(initializer)) return null;
  return Number(initializer.text.replaceAll('_', ''));
}

/** Every declaration of the registry as an entry; anything but an exported numeric const has no value. */
function registryEntries(source: string): RegistryEntry[] {
  const file = ts.createSourceFile(TIMEOUT_REGISTRY_MODULE, source, ts.ScriptTarget.Latest, true);
  return file.statements.flatMap((statement): RegistryEntry[] => {
    const reason = docCommentOf(statement, source);
    if (!ts.isVariableStatement(statement)) return [{ name: statement.getText(), value: null, reason }];
    const isExportedConst =
      statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true &&
      (statement.declarationList.flags & ts.NodeFlags.Const) !== 0;
    return statement.declarationList.declarations.map(({ name, initializer }) => ({
      name: name.getText(),
      value: isExportedConst ? numericValue(initializer) : null,
      reason,
    }));
  });
}

describe('the wait registry', () => {
  const entries = registryEntries(readFileSync(join(REPO_ROOT, TIMEOUT_REGISTRY_MODULE), 'utf8'));

  test('holds exactly the pinned entries, each with its reason', () => {
    expect(entries).toEqual(PINNED_ENTRIES);
  });

  test('reads every declaration of a statement', () => {
    const planted = registryEntries(
      '/** Why. */\nexport const FIRST_MS = 60_000,\n  SECOND_MS = 90_000;\nconst THIRD_MS = 1;\nlet FOURTH_MS;',
    );
    expect(planted.map(({ name, value }) => [name, value])).toEqual([
      ['FIRST_MS', 60_000],
      ['SECOND_MS', 90_000],
      ['THIRD_MS', null],
      ['FOURTH_MS', null],
    ]);
  });

  test('every entry outlasts the configured expect timeout and stays under the hard maximum', () => {
    for (const entry of entries) {
      expect(entry.value, `${entry.name} is an exported numeric constant`).not.toBeNull();
      expect(entry.value ?? 0).toBeGreaterThan(CONFIGURED_EXPECT_TIMEOUT_MS);
      expect(entry.value ?? Infinity).toBeLessThanOrEqual(MAX_REGISTERED_TIMEOUT_MS);
    }
  });

  test('every reason names an operation and its measured duration', () => {
    for (const entry of entries) expect(entry.reason, entry.name).toMatch(/^[A-Z].+\. .*\d+ s/);
  });
});

test('the configured expect timeout of every browser config matches the lint limit', () => {
  for (const config of [
    'playwright.config.ts',
    'playwright.audit.config.ts',
    'playwright.canary.config.ts',
  ]) {
    const source = readFileSync(join(REPO_ROOT, config), 'utf8');
    const configured = source.match(/expect:\s*\{\s*timeout:\s*([\d_]+)\s*\}/)?.[1];
    expect(Number(configured?.replaceAll('_', '')), config).toBe(CONFIGURED_EXPECT_TIMEOUT_MS);
  }
});

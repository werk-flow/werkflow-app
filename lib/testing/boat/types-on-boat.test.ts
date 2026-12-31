// Rule test: `types:generate -- --local` reads the stack on this machine only when that stack has
// this tree's schema (CI, a Boat machine, or a shared stack whose ledger matches the tree), and
// never falls back to the shared stack when Boat is unavailable.
// check:changed scans .github/workflows/ci.yml
import { expect, test } from 'bun:test';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  acceptedCiTypes,
  comparableWithStaging,
  typesHereReason,
  typesInputDigest,
  typesOnBoat,
  typesUnavailableNotice,
} from './types-on-boat';
import { temporaryDirectory } from '../temporary-directory';
import { WORKFLOWS_FOLDER } from '../ci-workflow';

const repositoryRoot = resolve(import.meta.dir, '../../..');
const noDrift = { stackOnly: [], treeOnly: [], changed: [], unverified: [], unknownVersions: [] };

test("Staging types match when only a view column's nullability or a blank line differs, never a table's column", () => {
  const types = (table: string, view: string, blank = ''): string =>
    `export type Database = {\n  // header\n${blank}  public: {\n    Tables: {\n      documents: { Row: { id: ${table}; }; };\n    };\n    Views: {\n      ordinary_documents: { Row: { ${view} }; };\n    };\n  };\n};\n`;
  const pinned = types('string', 'id: string; metadata: NonNullable<Json>; class:\n| "a"\n| null;', '\n');
  const staging = types('string', 'id: string | null; metadata: Json | null; class: "a" | null;');
  expect(comparableWithStaging(pinned)).toBe(comparableWithStaging(staging));
  const differs = (other: string) =>
    expect(comparableWithStaging(other)).not.toBe(comparableWithStaging(staging));
  differs(types('string | null', 'id: string | null; metadata: Json | null; class: "a" | null;'));
  differs(types('string', 'id: number | null; metadata: Json | null; class: "a" | null;'));
  differs(types('string', 'id: string | null; metadata: Json | null;'));
});

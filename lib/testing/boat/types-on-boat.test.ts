// Rule test: staging's generated types match the tree's where only its generator writes them
// differently, and never where a table's column differs.
import { expect, test } from 'bun:test';

import { comparableWithStaging } from './types-on-boat';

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

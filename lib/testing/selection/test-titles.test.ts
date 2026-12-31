import { describe, expect, test } from 'bun:test';
import { declaredTitles, resolveTitleReference } from './test-titles';

const spec = [
  "test.describe('Area @TAG', () => {",
  "  test.describe.configure({ mode: 'serial' });",
  '  test.beforeEach(async () => {});',
  "  test('A-01: first', async () => {",
  "    await test.step('opens the page', async () => {});",
  '  });',
  "  test.skip('A-02: skipped', async () => {});",
  "  test(`A-03: ${'templated'} title`, async () => {});",
  '  test(dynamicTitle, async () => {});',
  '});',
].join('\n');

describe('declared test titles', () => {
  test('reads each distinct raise message of an SQL file once', () => {
    const sql = [
      "if a then raise exception 'row % is missing', id; end if;",
      "if b then raise exception 'row % is missing', id; end if;",
      "RAISE EXCEPTION 'the owner''s role changed';",
      "-- raise exception 'a commented-out line assertion';",
      "/* raise exception 'a commented-out block assertion'; */",
    ].join('\n');
    expect(declaredTitles('supabase/tests/x.sql', sql)).toEqual([
      { kind: 'sql', title: 'row % is missing' },
      { kind: 'sql', title: "the owner's role changed" },
    ]);
  });
  test('resolves an exact title before a tag and a tag only at whole-tag boundaries', () => {
    const titles = declaredTitles('tests/area.spec.ts', spec);
    expect(resolveTitleReference(titles, 'A-01: first')).toHaveLength(1);
    expect(resolveTitleReference(titles, 'A-01')).toHaveLength(1);
    expect(resolveTitleReference(titles, 'A-0')).toHaveLength(0);
    expect(resolveTitleReference(titles, '@TAG')).toHaveLength(1);
  });
});

// Rule test: the reviewed-set probe refuses missing, dropped and recomputed premises.
import { expect, test } from 'bun:test';
import { latestDatabaseFunctions } from './database-functions';
import { unguardedReviewedSetActions } from './reviewed-set-actions';

const schema = `import { z } from '@/lib/zod';
export const confirmSchema = z.object({ importId: z.string(), priceFingerprint: z.string() });`;
const sql = (
  predicate = "if p_price_fingerprint is distinct from v_digest then raise exception 'prices_changed'; end if;",
): string => `
create function public.confirm_supplier_catalog_import(p_import_id uuid, p_price_fingerprint text)
returns void language plpgsql as $$ begin
  ${predicate}
  update public.items set price = 1 where import_id = p_import_id;
end $$;`;
const action = (argument: string): string => `'use server';
import { confirmSchema as inputSchema } from './schemas';
export async function confirmWholesalerImport(rawInput: unknown) {
  const parsed = inputSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false };
  ${argument}
}`;
const scan = (source: string, database = sql(), shape = schema): string[] => {
  const files: Readonly<Record<string, string>> = {
    'lib/probe/actions.ts': source,
    'lib/probe/schemas.ts': shape,
  };
  return unguardedReviewedSetActions(
    ['lib/probe/actions.ts'],
    (path) => files[path] ?? null,
    latestDatabaseFunctions([{ file: 'probe.sql', sql: database }]),
  );
};
const finding = ['lib/probe/actions.ts::confirmWholesalerImport'];
const write = (
  value: string,
): string => `await db.rpc('confirm_supplier_catalog_import', rpcArgs('confirm_supplier_catalog_import', {
  p_import_id: parsed.data.importId, p_price_fingerprint: ${value}
}));`;

test('app#536: the schema accepts a fingerprint but the confirm drops it', () => {
  // Reduced from 12928155e^: the action parsed the fingerprint, yet the RPC
  // carried only the import id, unit mapping and rebates. 12928155e forwards it.
  expect(
    scan(
      action(`await db.rpc('confirm_supplier_catalog_import', rpcArgs('confirm_supplier_catalog_import', {
    p_import_id: parsed.data.importId,
  }));`),
    ),
  ).toEqual(finding);
  expect(scan(action(write('parsed.data.priceFingerprint')))).toEqual([]);
});

test('an aggregate id or attempt key does not identify a reviewed set', () => {
  expect(scan(action(write('parsed.data.importId')))).toEqual(finding);
  expect(
    scan(action(write('parsed.data.attemptKey')), sql(), schema.replace('priceFingerprint', 'attemptKey')),
  ).toEqual(finding);
  expect(
    scan(
      action(write('parsed.data.priceFingerprint')),
      sql(),
      schema.replace('priceFingerprint', 'otherValue'),
    ),
  ).toEqual(finding);
});

test('a mutable alias cannot replace the shown premise with fresh data', () => {
  expect(
    scan(action(`let shown = parsed.data.priceFingerprint; shown = fresh.fingerprint; ${write('shown')}`)),
  ).toEqual(finding);
});

test('logging, returning or reading a premise does not filter a write', () => {
  expect(
    scan(action(`log(parsed.data.priceFingerprint); return { revision: parsed.data.priceFingerprint };`)),
  ).toEqual(finding);
  expect(scan(action(write("'current-digest'")))).toEqual(finding);
  expect(
    scan(
      action(
        `const fresh = await db.rpc('preview_prices', { p_hash: parsed.data.priceFingerprint }); ${write('fresh.data.fingerprint')}`,
      ),
    ),
  ).toEqual(finding);
});

test('aliases, destructuring, imported schema composition and arrow actions retain their premise', () => {
  expect(
    scan(action(`const input = parsed.data; const { priceFingerprint: shown } = input; ${write('shown')}`)),
  ).toEqual([]);
  const composed = `import { base } from './base'; export const confirmSchema = base.extend({ priceFingerprint: z.string() });`;
  expect(scan(action(write('parsed.data.priceFingerprint')), sql(), composed)).toEqual([]);
  expect(
    scan(
      action(write('parsed.data.priceFingerprint')).replace(
        'export async function confirmWholesalerImport(rawInput: unknown)',
        'export const confirmWholesalerImport = async (rawInput: unknown) =>',
      ),
    ),
  ).toEqual([]);
});

test('SQL must compare the forwarded parameter, not only store it or return it', () => {
  expect(scan(action(write('parsed.data.priceFingerprint')), sql('perform p_price_fingerprint;'))).toEqual(
    finding,
  );
  expect(
    scan(
      action(write('parsed.data.priceFingerprint')),
      sql("raise notice 'if p_price_fingerprint = v_digest then';"),
    ),
  ).toEqual(finding);
  expect(
    scan(
      action(write('parsed.data.priceFingerprint')),
      sql('update public.items set digest = p_price_fingerprint where id = p_import_id;'),
    ),
  ).toEqual(finding);
});

test('a read comparison alone does not guard the later write', () => {
  expect(
    scan(
      action(write('parsed.data.priceFingerprint')),
      sql('perform 1 from public.items where digest = p_price_fingerprint;'),
    ),
  ).toEqual(finding);
});

test('a direct update or delete uses the input revision as a filter, not an assignment', () => {
  const source = (query: string): string =>
    action(query).replace('confirmWholesalerImport', 'removeConnection');
  expect(
    scan(source(`await db.from('connections').delete().eq('revision', parsed.data.priceFingerprint);`)),
  ).toEqual([]);
  expect(
    scan(
      source(
        `await db.from('connections').update({ revision: parsed.data.priceFingerprint }).eq('id', parsed.data.importId);`,
      ),
    ),
  ).toEqual(['lib/probe/actions.ts::removeConnection']);
});

test('a shown ids schema and SQL ANY filter bind the removed set', () => {
  const shape = `export const confirmSchema = z.object({ shownIds: z.array(z.string()) });`;
  const database = `create function public.remove_rows(p_ids uuid[]) returns void language sql as $$ delete from public.items where id = any(p_ids) $$;`;
  expect(
    scan(action(`await db.rpc('remove_rows', { p_ids: parsed.data.shownIds });`), database, shape),
  ).toEqual([]);
});

test('one guarded write cannot hide a second write without the reviewed premise', () => {
  expect(
    scan(
      action(
        `${write('parsed.data.priceFingerprint')} await db.rpc('remove_other_rows', { p_import_id: parsed.data.importId });`,
      ),
    ),
  ).toEqual(finding);
});

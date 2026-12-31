// Rule test: the reviewed-set probe refuses missing, dropped and recomputed premises.
import { expect, test } from 'bun:test';
import { latestDatabaseFunctions } from './database-functions';
import { reviewedSetFindings } from './reviewed-set-actions';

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
const inspect = (
  source: string,
  { database = sql(), shape = schema, debt = new Set<string>(), others = {} } = {},
): ReturnType<typeof reviewedSetFindings> => {
  const files: Readonly<Record<string, string>> = {
    'lib/probe/actions.ts': source,
    'lib/probe/schemas.ts': shape,
    ...others,
  };
  return reviewedSetFindings(
    ['lib/probe/actions.ts'],
    (path) => files[path] ?? null,
    latestDatabaseFunctions([{ file: 'probe.sql', sql: database }]),
    debt,
  );
};
const scan = (source: string, database = sql(), shape = schema): string[] =>
  inspect(source, { database, shape }).findings.map(({ key }) => key);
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
  expect(
    scan(
      action(write('parsed.data.priceFingerprint')),
      sql('perform 1 from public.items where digest = p_price_fingerprint for update;'),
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

test('a stale-input notice does not refuse the write, but exception and return do', () => {
  const query = action(write('parsed.data.priceFingerprint'));
  expect(
    scan(
      query,
      sql("if p_price_fingerprint is distinct from v_digest then raise notice 'prices_changed'; end if;"),
    ),
  ).toEqual(finding);
  expect(scan(query, sql('if p_price_fingerprint is distinct from v_digest then return; end if;'))).toEqual(
    [],
  );
});

test('a return after an applied write is not a stale-input refusal', () => {
  expect(
    scan(
      action(write('parsed.data.priceFingerprint')),
      sql(
        'update public.items set price = 2; if p_price_fingerprint is distinct from v_digest then return; end if;',
      ),
    ),
  ).toEqual(finding);
});

test('each mutation through a builder binding needs its own revision filter', () => {
  const guarded = `await db.from('items').delete().eq('revision', parsed.data.priceFingerprint);`;
  const split = `const builder = db.from('items'); await builder.delete().eq('id', parsed.data.importId)`;
  expect(scan(action(`${guarded} ${split};`))).toEqual(finding);
  expect(scan(action(`${split}.eq('revision', parsed.data.priceFingerprint);`))).toEqual([]);
  expect(
    scan(
      action(
        `const builder = db.from('items'); const removing = builder.delete(); await removing.eq('revision', parsed.data.priceFingerprint);`,
      ),
    ),
  ).toEqual([]);
});

test('a JSON predicate must compare the reviewed field or the whole value, not just its id', () => {
  const query = action(`await db.rpc('remove_rows', { p_input: parsed.data });`);
  const database = (where: string): string =>
    `create function public.remove_rows(p_input jsonb) returns void language sql as $$ delete from public.items where ${where} $$;`;
  expect(scan(query, database("batch_id = p_input ->> 'importId'"))).toEqual(finding);
  expect(scan(query, database("batch_id = (p_input) ->> 'importId'"))).toEqual(finding);
  expect(scan(query, database("batch_id = p_input::jsonb ->> 'importId'"))).toEqual(finding);
  expect(scan(query, database("batch_id = p_input['importId']"))).toEqual(finding);
  expect(scan(query, database("digest = p_input ->> 'priceFingerprint'"))).toEqual([]);
  expect(scan(query, database("(p_input ->> 'priceFingerprint')::text = digest"))).toEqual([]);
  expect(scan(query, database('reviewed_input = p_input'))).toEqual([]);
  expect(
    scan(
      action(
        `await db.rpc('remove_rows', { p_input: { id: parsed.data.importId, shown: parsed.data.priceFingerprint } });`,
      ),
      database("digest = p_input ->> 'shown'"),
    ),
  ).toEqual([]);
});

test('a JSON key named where cannot turn a revision assignment into a filter', () => {
  const query = action(`await db.rpc('remove_rows', { p_input: parsed.data });`);
  const database = `create function public.remove_rows(p_input jsonb) returns void language sql as $$ update public.items set note = p_input ->> 'where', digest = p_input ->> 'priceFingerprint' where id = (p_input ->> 'importId')::uuid $$;`;
  expect(scan(query, database)).toEqual(finding);
});

test('a later exception cannot turn an earlier notice branch into a refusal', () => {
  const database = sql(
    "if p_price_fingerprint is distinct from v_digest then raise notice 'changed'; end if; if v_id is null then raise exception 'missing'; end if;",
  );
  expect(scan(action(write('parsed.data.priceFingerprint')), database)).toEqual(finding);
});

test('a shadowed builder cannot lend its filters to the outer mutation', () => {
  const query = `const removing = db.from('items').delete();
    { const removing = db.from('items').delete(); await removing.eq('revision', parsed.data.priceFingerprint); }
    await removing.eq('id', parsed.data.importId);`;
  expect(scan(action(query))).toEqual(finding);
});

test('an assignment subquery cannot supply the mutation predicate', () => {
  const query = action(`await db.rpc('remove_rows', { p_input: parsed.data });`);
  const database = `create function public.remove_rows(p_input jsonb) returns void language sql as $$ update public.items set label = (select label from public.labels where digest = p_input ->> 'priceFingerprint') where batch_id = p_input ->> 'importId' $$;`;
  expect(scan(query, database)).toEqual(finding);
});

test('qualified or repeated casts still leave an id-only JSON extraction', () => {
  const query = action(`await db.rpc('remove_rows', { p_input: parsed.data });`);
  for (const expression of [
    "p_input::pg_catalog.jsonb ->> 'importId'",
    "(p_input::jsonb)::pg_catalog.jsonb ->> 'importId'",
  ]) {
    const database = `create function public.remove_rows(p_input jsonb) returns void language sql as $$ delete from public.items where batch_id = ${expression} $$;`;
    expect(scan(query, database)).toEqual(finding);
  }
});

test('a rebound builder cannot borrow a later mutation filter', () => {
  const query = `let q = db.from('items').delete();
    await q.eq('id', parsed.data.importId);
    q = db.from('items').delete();
    await q.eq('id', parsed.data.importId).eq('digest', parsed.data.priceFingerprint);`;
  expect(scan(action(query))).toEqual(finding);
  const inline = `let q = db.from('items').delete().eq('digest', parsed.data.priceFingerprint);
    await q.eq('id', parsed.data.importId);
    q = db.from('items').delete().eq('digest', parsed.data.priceFingerprint);
    await q.eq('id', parsed.data.importId);`;
  expect(scan(action(inline))).toEqual([]);
});

test('a RETURNING comparison is an answer, not the mutation predicate', () => {
  const database = (where: string, returning: string): string =>
    `create function public.confirm_supplier_catalog_import(p_import_id uuid, p_price_fingerprint text) returns boolean language sql as $$ update public.items set price = 1 where ${where} returning ${returning} $$;`;
  const query = action(write('parsed.data.priceFingerprint'));
  expect(scan(query, database('id = p_import_id', 'digest = p_price_fingerprint'))).toEqual(finding);
  expect(scan(query, database('id = p_import_id and digest = p_price_fingerprint', 'true'))).toEqual([]);
});

const HEAD = "'use server';\n";
const DISCARD = "await db.rpc('discard_x', { p_id: id });";
const GUARDED = `const parsed = inputSchema.safeParse(raw); ${write('parsed.data.priceFingerprint')}`;

test('an action is found however it is declared and exported', () => {
  for (const [form, source] of Object.entries({
    declaration: `export async function discardX(id: string) { ${DISCARD} }`,
    arrow: `export const discardX = async (id: string) => { ${DISCARD} };`,
    'export list': `async function discardX(id: string) { ${DISCARD} }\nexport { discardX };`,
    'renamed export': `async function dropX(id: string) { ${DISCARD} }\nexport { dropX as discardX };`,
    default: `export default async function discardX(id: string) { ${DISCARD} }`,
    're-export': `export { discardX } from './other';`,
    'export star': `export * from './other';`,
    'missing module': `export { discardX } from './gone';`,
    wrapped: `export const discardX = wrap(async (id: string) => { ${DISCARD} });`,
    'wrapped by name': `async function dropX(id: string) { ${DISCARD} }\nexport const discardX = wrap(dropX);`,
    conditional: `export const discardX = on ? async (id: string) => { ${DISCARD} } : async () => {};`,
    nullish: `export const discardX = given ?? (async (id: string) => { ${DISCARD} });`,
    'wrapped branch': `async function safe() {}\nexport const discardX = wrap(on ? safe : actions.drop);`,
    'unreadable value': `export const discardX = actions.discard;`,
    'quoted rpc': `export async function discardX(id: string) { await db['rpc']('discard_x', { p_id: id }); }`,
    'local function': `async function drop(id: string) { ${DISCARD} }\nexport async function discardX(id: string) { await drop(id); }`,
    overload: `export async function discardX(id: string): Promise<void>;\nexport async function discardX(id: string) { ${DISCARD} }`,
  })) {
    const others = { 'lib/probe/other.ts': `export async function discardX(id: string) { ${DISCARD} }` };
    expect(
      inspect(HEAD + source, { others }).findings.map(({ key }) => key),
      form,
    ).toEqual(['lib/probe/actions.ts::discardX']);
  }
  const two = `export const discardX = async (id: string) => { ${DISCARD} }, removeY = async (id: string) => { ${DISCARD} };`;
  expect(scan(HEAD + two)).toEqual(['lib/probe/actions.ts::discardX', 'lib/probe/actions.ts::removeY']);
});

test('an action that carries its premise passes in every export form', () => {
  for (const source of [
    `async function confirmX(raw: unknown) { ${GUARDED} }\nexport { confirmX };`,
    `export const confirmX = wrap(async (raw: unknown) => { ${GUARDED} }, { retries: 0 });`,
    `export async function confirmX(raw: string): Promise<void>;\nexport async function confirmX(raw: unknown) { ${GUARDED} }`,
    `export const confirmX = on ? async (raw: unknown) => { ${GUARDED} } : async (raw: unknown) => { ${GUARDED} };`,
  ])
    expect(
      scan(`${HEAD}import { confirmSchema as inputSchema } from './schemas';\n${source}`),
      source,
    ).toEqual([]);
  const half = `export const confirmX = on ? async (raw: unknown) => { ${GUARDED} } : async (id: string) => { ${DISCARD} };`;
  expect(scan(`${HEAD}import { confirmSchema as inputSchema } from './schemas';\n${half}`)).toEqual([
    'lib/probe/actions.ts::confirmX',
  ]);
});

const REASON = '// reviewed-set: one-row — it deletes the one shown row, which nothing edits later';
const discard = (name: string): string => `export async function ${name}(id: string) { ${DISCARD} }`;
/** What the check reports for the source: the refused actions, then the comments that excuse none. */
const problems = (source: string, debt?: Set<string>): string[] => {
  const others = {
    'lib/probe/other.ts': `\n${REASON}\n${discard('discardX')}`,
    'lib/probe/empty.ts': 'export {};',
  };
  const { findings, unused } = inspect(HEAD + source, { debt, others });
  return [
    ...findings.flatMap(({ key, problem }) => (problem === null ? [] : [`${key.split('::')[1]} ${problem}`])),
    ...unused.map((at) => `unused ${at.split(':')[1]}`),
  ];
};
const MISSING = 'has no "// reviewed-set: <reason> — <why>" comment directly above it';

test('a full reason excuses the one action it stands above', () => {
  expect(problems(`${REASON}\n${discard('discardX')}`)).toEqual([]);
  expect(
    problems(`${REASON}\nasync function dropX(id: string) { ${DISCARD} }\nexport { dropX as discardX };`),
  ).toEqual([]);
  expect(problems(`export {\n  ${REASON}\n  discardX,\n} from './other';`)).toEqual([]);
  // Another rule's comment may stand between them.
  expect(
    problems(
      `${REASON}\n// separate-writes: independent — each write is complete alone\n${discard('discardX')}`,
    ),
  ).toEqual([]);
  expect(problems(`${REASON}\n${discard('discardX')}\n${discard('removeY')}`)).toEqual([
    `removeY ${MISSING}`,
  ]);
});

test('a star export states no reason: its action must be exported by name', () => {
  const star = `discardX comes from an "export *", which can't state a reason per action; export the action by name`;
  expect(problems(`export * from './other';`)).toEqual([star]);
  // The comment above one star export must not excuse an action that a later one brings.
  expect(problems(`${REASON}\nexport * from './empty';\nexport * from './other';`)).toEqual([
    star,
    'unused 2',
  ]);
  expect(problems(`${discard('removeY')}\nexport * from './other';`)).toEqual([star, `removeY ${MISSING}`]);
});

test('a type-only export runs nothing and needs no reason', () => {
  for (const source of [
    `export type { discardX } from './other';`,
    `export { type discardX } from './other';`,
    `import type { discardX } from './other';\nexport { discardX };`,
    `import { type discardX } from './other';\nexport { discardX };`,
    `export type * from './other';`,
    `export type discardX = string;`,
  ])
    expect(problems(source), source).toEqual([]);
  expect(problems(`export { discardX } from './other';`)).toEqual([`discardX ${MISSING}`]);
});

test('one comment above two actions excuses the first one only', () => {
  const body = `async (id: string) => { ${DISCARD} }`;
  expect(problems(`${REASON}\nexport const discardX = ${body}, removeY = ${body};`)).toEqual([
    `removeY ${MISSING}`,
  ]);
  expect(
    problems(
      `${REASON}\nasync function dropX(id: string) { ${DISCARD} }\nexport { dropX as discardX, dropX as removeX };`,
    ),
  ).toEqual(['removeX shares its reviewed-set comment with another case; give each its own']);
});

test('a missing, unknown, short, misplaced or unused reason is refused', () => {
  const action = discard('discardX');
  expect(problems(action)).toEqual([`discardX ${MISSING}`]);
  expect(problems(`${REASON.replace('one-row', 'fine')}\n${action}`)[0]).toContain(
    'has the unknown reviewed-set reason "fine"',
  );
  expect(problems(`// reviewed-set: one-row — one row\n${action}`)[0]).toContain(
    'needs a "— <why>" of 30 or more',
  );
  expect(problems(`${REASON}\n\n${action}`)).toEqual([`discardX ${MISSING}`, 'unused 2']);
  expect(problems(`const text = \`\n${REASON}\`; ${action}`)).toEqual([`discardX ${MISSING}`]);
  expect(problems(`${REASON}\nexport async function deleteX(id: string) { ${DISCARD} }`)).toEqual([
    'unused 2',
  ]);
});

test('known debt needs no comment and takes none', () => {
  const debt = new Set(['lib/probe/actions.ts::discardX']);
  expect(problems(discard('discardX'), debt)).toEqual([]);
  expect(problems(`${REASON}\n${discard('discardX')}`, debt)).toEqual(['unused 2']);
  // Another file or an empty list excuses nothing.
  expect(problems(discard('discardX'), new Set(['lib/other/actions.ts::discardX']))).toEqual([
    `discardX ${MISSING}`,
  ]);
});

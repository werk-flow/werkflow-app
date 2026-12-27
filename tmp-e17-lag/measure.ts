import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

// The private probe stays outside Git. Pin its bytes before applying edits by source line.
const directory = resolve(homedir(), '.local/share/werkflow/sidebar-lag/204c9d9e58');
const source = readFileSync(process.env.SIDEBAR_PROBE ?? resolve(directory, 'base.ts'), 'utf8');
if (
  createHash('sha256').update(source).digest('hex') !==
  'aba82cb17fa4825fc3be7951c5db3f4ff8656d1dd20dde3c72324c81f539f1e8'
)
  throw Error('Unexpected sidebar probe version');

const lines = source.split('\n');
const keep = (from: number, through: number) => lines.slice(from - 1, through).join('\n');
const adapted = [
  keep(1, 19),
  `const selected = z.enum(['admin', 'buero', 'employee']).parse(process.argv[2]);
const out = resolve(root, 'tmp-e17-lag', selected);
mkdirSync(out, { recursive: true });
const limit = () => 10;`,
  keep(21, 25),
  'const roleNames = [selected];',
  keep(27, 77),
  `  const { data: owned } = await createAdminClient().from('organizations').select('name').in('id', ids).throwOnError();
  if (owned.some(({name}) => !name.endsWith(' ' + world.runId))) throw Error('Refusing unowned cleanup');`,
  keep(78, 96),
  `  const { data: remaining } = await createAdminClient().from('organizations').select('id').in('id', ids).throwOnError();
  console.log('cleanup', selected, world.runId, ids, 'remaining', remaining.length, new Date().toISOString());
  if (remaining.length) throw Error('Cleanup incomplete');`,
  keep(97, 97),
  'async function* collectRole() {',
  keep(105, 105),
  `    const { data: present } = await createAdminClient().from('organizations').select('id').eq('id', testAiOrganizationId(root)).throwOnError();
    if (present.length) throw Error('Checkout KI organization already exists');
    const world = await createTestWorld(saveWorld);`,
  keep(107, 131),
  keep(132, 132).replace("'span'", "':scope > span:nth-of-type(2)'"),
  keep(133, 140),
  "          if (!unique.length || unique.some(link => !link.label)) throw Error('Missing sidebar labels');",
  keep(141, 144),
  `            let load = loadavg()[0] ?? 100;
            while (load >= limit()) {
              console.log('capacity wait', role, link.href, load, new Date().toISOString());
              yield;
              load = loadavg()[0] ?? 100;
            }
            console.log('batch', role, link.href, load, new Date().toISOString());`,
  keep(154, 181),
  `                const proof = role === 'admin' && !run && ['/dashboard','/aufgaben'].includes(link.href);
                const capture = proof ? page.waitForEvent('console', {predicate: msg => msg.text() === 'e17-usable', timeout: 30000})
                  .then(() => page.screenshot({path: resolve(out, link.href.slice(1) + '.png')}))
                  .then(() => 'captured', error => String(error)) : undefined;`,
  keep(182, 183).replace('target }', 'target, proof }'),
  keep(184, 285) + ' {',
  keep(286, 286),
  `                        if (proof) console.debug('e17-usable');
                      }`,
  keep(287, 323).replace('link.href },', 'link.href, proof },'),
  keep(324, 333),
  "                if (capture) console.log('proof', link.href, await capture);",
  keep(334, 363),
  `}
const collector = collectRole();
for (;;) {
  while ((loadavg()[0] ?? 100) >= limit())
    await new Promise(resolveCapacity => setTimeout(resolveCapacity, 15000));
  const result = await withStackLock(
    { mode: 'exclusive', operation: 'E17 sidebar lag measurements', repositoryRoot: root },
    () => collector.next(),
  );
  if (result.done) break;
}
`,
].join('\n');

const cache = resolve(import.meta.dir, '../.agent-logs');
mkdirSync(cache, { recursive: true });
const path = resolve(cache, `sidebar-lag-${randomUUID()}.ts`);
writeFileSync(path, adapted, { mode: 0o600, flag: 'wx' });
if (process.argv[2] === '--prepare') console.log(path);
else await import(path);

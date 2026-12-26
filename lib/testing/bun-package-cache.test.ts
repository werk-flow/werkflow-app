// Rule test: only main saves the large caches. GitHub keeps 10 GB for the whole repository and drops
// what was used least recently, and a cache saved on another branch or on a pull request can be read
// by nobody else. One copy of the Bun packages (about 0.5 GB) per branch pushed out the phone app's
// compiler caches, and its iPhone job then built from nothing. After a new Supabase CLI, five copies
// of the stack's images (1.2 GB each) took the list past 10 GB again.
// check:changed scans .github/**/*.{yml,yaml}
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const repositoryRoot = resolve(import.meta.dir, '../..');
/** The paths of the large caches, as a step names them. */
const LARGE_CACHES = ['.bun/install/cache', 'supabase-images.tar'];
const ONLY_MAIN = /^github\.ref == 'refs\/heads\/main' && [^|]+$/;

type Step = { uses: string; condition: string };

/** Every step below `value` that names `path`. */
function cacheSteps(value: unknown, path: string): Step[] {
  if (typeof value !== 'object' || value === null) return [];
  const nested = Object.values(value).flatMap((part) => cacheSteps(part, path));
  if (!('uses' in value) || !JSON.stringify(value).includes(path)) return nested;
  return [{ uses: String(value.uses), condition: 'if' in value ? String(value.if) : '' }, ...nested];
}

const saves = ({ uses }: Step): boolean => !uses.startsWith('actions/cache/restore@');
const savesOffMain = (step: Step): boolean =>
  saves(step) && !(step.uses.startsWith('actions/cache/save@') && ONLY_MAIN.test(step.condition));

const definitions = readdirSync(resolve(repositoryRoot, '.github'), { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.ya?ml$/.test(name))
  .map((name) => Bun.YAML.parse(readFileSync(resolve(repositoryRoot, '.github', name), 'utf8')));

test.each(LARGE_CACHES)('only main saves %s', (path) => {
  const steps = cacheSteps(definitions, path);
  expect(
    steps.filter(savesOffMain),
    'Restore with actions/cache/restore, and save with actions/cache/save on main only',
  ).toEqual([]);
  expect(steps.filter(saves), 'main saves it once').toHaveLength(1);
});

test('the scan refuses every step that saves the cache off main', () => {
  const refused = (step: string): boolean =>
    cacheSteps(Bun.YAML.parse(`jobs:\n  a:\n    steps:\n      - ${step}`), '.bun/install/cache').some(
      savesOffMain,
    );
  const at = 'with: { path: ~/.bun/install/cache }';
  expect(refused(`{ uses: actions/cache@1, ${at} }`)).toBe(true);
  expect(refused(`{ uses: actions/cache@1, if: "github.ref == 'refs/heads/main' && true", ${at} }`)).toBe(
    true,
  );
  expect(refused(`{ uses: actions/cache/save@1, ${at} }`)).toBe(true);
  expect(
    refused(`{ uses: actions/cache/save@1, if: "github.ref == 'refs/heads/main' && a || b", ${at} }`),
  ).toBe(true);
  expect(refused(`{ uses: actions/cache/save@1, if: "github.ref == 'refs/heads/main' && a", ${at} }`)).toBe(
    false,
  );
  expect(refused(`{ uses: actions/cache/restore@1, ${at} }`)).toBe(false);
});

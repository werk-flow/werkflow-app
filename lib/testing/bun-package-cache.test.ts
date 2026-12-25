// Rule test: only main saves the Bun package cache. GitHub keeps 10 GB for the whole repository and
// drops what was used least recently, and a cache saved on another branch or on a pull request can
// be read by nobody else. One copy of about 0.5 GB per branch pushed out the phone app's compiler
// caches, and its iPhone job then built from nothing.
// check:changed scans .github/**/*.{yml,yaml}
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const repositoryRoot = resolve(import.meta.dir, '../..');
const BUN_PACKAGES = '.bun/install/cache';
const ONLY_MAIN = /^github\.ref == 'refs\/heads\/main' && [^|]+$/;

type Step = { uses: string; condition: string };

/** Every step below `value` that names the Bun package cache as its path. */
function bunCacheSteps(value: unknown): Step[] {
  if (typeof value !== 'object' || value === null) return [];
  const nested = Object.values(value).flatMap(bunCacheSteps);
  if (!('uses' in value) || !JSON.stringify(value).includes(BUN_PACKAGES)) return nested;
  return [{ uses: String(value.uses), condition: 'if' in value ? String(value.if) : '' }, ...nested];
}

const saves = ({ uses }: Step): boolean => !uses.startsWith('actions/cache/restore@');
const savesOffMain = (step: Step): boolean =>
  saves(step) && !(step.uses.startsWith('actions/cache/save@') && ONLY_MAIN.test(step.condition));

const steps = readdirSync(resolve(repositoryRoot, '.github'), { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.ya?ml$/.test(name))
  .flatMap((name) =>
    bunCacheSteps(Bun.YAML.parse(readFileSync(resolve(repositoryRoot, '.github', name), 'utf8'))),
  );

test('only main saves the Bun package cache', () => {
  expect(
    steps.filter(savesOffMain),
    'Restore with actions/cache/restore, and save with actions/cache/save on main only',
  ).toEqual([]);
  expect(steps.filter(saves), 'main saves it once').toHaveLength(1);
});

test('the scan refuses every step that saves the cache off main', () => {
  const refused = (step: string): boolean =>
    bunCacheSteps(Bun.YAML.parse(`jobs:\n  a:\n    steps:\n      - ${step}`)).some(savesOffMain);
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

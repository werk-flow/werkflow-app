// Rule test: switching theme cannot change the app shell's layout or override a primitive's state.
// check:changed scans {app,components,hooks,lib}/**/*.{ts,tsx,js,jsx,mts,mjs,cts,cjs,css}
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dir, '../..');

test('the app shell uses theme tokens instead of dark utilities or script branches', () => {
  const offenders: string[] = [];
  const files = new Bun.Glob('{app,components,hooks,lib}/**/*.{ts,tsx,js,jsx,mts,mjs,cts,cjs,css}');
  for (const file of files.scanSync({ cwd: root })) {
    if (file.includes('.test.')) continue;
    let source = readFileSync(resolve(root, file), 'utf8');
    if (file === 'components/shared/standalone-screen.tsx')
      source = source.replace(/<LogoImage [^>]*>/g, (logo) =>
        logo.replace(/\bdark:(hidden|block)(?=[\s"])/g, ''),
      );
    // A dark state utility can also outrank the caller's fill on a checked primitive.
    if (/\bdark:\S/.test(source)) offenders.push(file);
    if (!file.endsWith('.css') && /prefers-color-scheme/i.test(source.replace(/\/\*[\s\S]*?\*\//g, '')))
      offenders.push(file);
  }
  expect(offenders).toEqual([]);
});

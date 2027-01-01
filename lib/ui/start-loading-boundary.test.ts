// check:changed scans {app,components,hooks,lib}/**/*.{ts,tsx}
import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { sourceImportGraph } from '../testing/evidence/group-evidence';

const repositoryRoot = resolve(import.meta.dir, '../..');
const LOADING_VIEW = 'app/(app)/dashboard/loading.tsx';
/** The live start pages of Admin and Büro, and the report their figures come from. */
const OFFICE_ONLY =
  /^(?:components\/dashboard\/(?:use-weekly-figures|weekly-figures|owner-start|office-start|office-start-(?:layout|parts|sections))\.tsx?|lib\/weekly-numbers\/.*)$/;

test("the start page's loading view, which the field worker's browser gets too, carries no live office view", async () => {
  const files = await Array.fromAsync(
    new Bun.Glob('{app,components,hooks,lib}/**/*.{ts,tsx}').scan({ cwd: repositoryRoot }),
  );
  const reached = [...sourceImportGraph(repositoryRoot, files, [LOADING_VIEW], 'runtime').keys()];
  expect(reached).toContain('components/dashboard/weekly-figures-frame.tsx');
  expect(reached.filter((file) => OFFICE_ONLY.test(file))).toEqual([]);
});

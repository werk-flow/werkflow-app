// Rule test: a change plan selects the layout sweeps whose audited pages, tabs and dialogs render a changed product file, and a shared control selects none.
// check:changed scans {app,components,hooks,lib}/**
import { expect, test } from 'bun:test';
import { Glob } from 'bun';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sourceImportGraph } from '../evidence/group-evidence';
import { renderedSurfaceFiles, routeFiles, SHARED_SURFACE_LIMIT, surfaceRoots } from './surface-closure';
import { SURFACE_GROUPS, surfaceTests, surfaceTargets } from './surface-groups';
import { SKELETON_ROUND_PARTS } from '../skeleton-geometry/rounds';

const ROOT = resolve(import.meta.dir, '../../..');
const ROOTS = surfaceRoots(ROOT);
const routes = routeFiles(ROOT);
const FILES = ['app', 'components', 'hooks', 'lib'].flatMap((directory) =>
  [...new Glob('**/*').scanSync({ cwd: join(ROOT, directory), onlyFiles: true })].map(
    (file) => `${directory}/${file.replaceAll('\\', '/')}`,
  ),
);
const RENDERED = renderedSurfaceFiles(sourceImportGraph(ROOT, FILES, [...ROOTS.values()].flat()), ROOTS);
const sweepsOf = (file: string): string[] =>
  [...RENDERED].filter(([, files]) => files.includes(file)).map(([group]) => group);

test('every audited page and dialog selects the sweep that audits it', () => {
  for (const group of SURFACE_GROUPS) {
    const rendered = RENDERED.get(`audit:layout:${group}`) ?? [];
    for (const piece of surfaceTests(group)) {
      // A route the inventory names without its page would select nothing, so the next page could fall outside.
      if (piece.defaultView) {
        const files = routes.get(piece.route) ?? [];
        expect(
          files.filter((file) => file.endsWith('/page.tsx')),
          `${piece.route} has one page`,
        ).toHaveLength(1);
        expect(rendered, `${group} renders ${piece.route}`).toEqual(expect.arrayContaining(files));
      }
      for (const dialog of piece.dialogs) {
        const component = dialog.key.slice(0, dialog.key.indexOf('#'));
        expect(existsSync(join(ROOT, component)), `${dialog.opener} lives in ${component}`).toBe(true);
        expect(rendered, `${group} renders ${component}`).toContain(component);
      }
    }
  }
});

test('the job pages and the edit dialog of #393 select the job sweep', () => {
  expect(sweepsOf('components/auftraege/job-detail/job-detail-header.tsx')).toContain('audit:layout:job');
  expect(sweepsOf('components/auftraege/forms/edit-job-dialog.tsx')).toContain('audit:layout:job');
});

test('a shared control selects no sweep, and the data layer and tests select none', () => {
  for (const file of ['components/ui/button.tsx', 'components/ui/dialog.tsx'])
    expect(sweepsOf(file), `${file} is rendered by more than ${SHARED_SURFACE_LIMIT} sweeps`).toEqual([]);
  for (const files of RENDERED.values())
    expect(files.filter((file) => !/^(?:app|components|hooks)\//.test(file))).toEqual([]);
});

test('each area with pages selects its skeleton capture round on the same rendered inputs', () => {
  for (const group of SURFACE_GROUPS) {
    if (!surfaceTargets(group).length || SKELETON_ROUND_PARTS[group] === 0) {
      expect(RENDERED.has(`audit:layout:skeletons:${group}`)).toBe(false);
      continue;
    }
    expect(RENDERED.get(`audit:layout:skeletons:${group}`)).toEqual(RENDERED.get(`audit:layout:${group}`));
  }
});

test('split skeleton rounds keep their area selection', () => {
  for (const [part, area] of [
    ['settings-2', 'settings'],
    ['settings-3', 'settings'],
    ['service-2', 'service'],
  ]) {
    expect(RENDERED.get(`audit:layout:skeletons:${part}`)).toEqual(RENDERED.get(`audit:layout:${area}`));
  }
});

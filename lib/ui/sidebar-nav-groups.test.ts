import { expect, test } from 'bun:test';
import { Constants } from '@werkflow/database-types';

import { aiNavEntry } from '@/components/sidebar/ai-nav-entry';
import { isNavItemActive, navItemsFor } from '@/components/sidebar/sidebar-nav-items';

// Rule test: the sidebar reads as a few named areas instead of one flat list
// (werk-flow/werkflow-planning#912). `group` is a required field, so a link without one does not
// type-check; this holds what the type cannot: an area is one block, and WerkFlow KI sits in one.

/** The sidebar of a role, as its areas in order with their links. */
function areas(role: Parameters<typeof navItemsFor>[0]): [string, string[]][] {
  const blocks: [string, string[]][] = [];
  for (const { group, href } of navItemsFor(role)) {
    const last = blocks.at(-1);
    if (last?.[0] === group) last[1].push(href);
    else blocks.push([group, [href]]);
  }
  return blocks;
}

test.each([...Constants.public.Enums.org_role])('every area of the %s sidebar is one block', (role) => {
  const names = areas(role).map(([name]) => name);
  expect(new Set(names).size).toBe(names.length);
  expect(names[0]).toBe('Start');
});

test.each(['admin', 'buero'] as const)('the %s office opens templates under the work entry', (role) => {
  const links = navItemsFor(role);
  expect(links.some((item) => item.href === '/arbeitsvorlagen')).toBe(false);
  const current = (route: string) =>
    links.filter((item) => isNavItemActive(item, route)).map((item) => item.href);
  expect(current('/arbeitsvorlagen')).toEqual(['/auftraege']);
  expect(current('/arbeitsvorlagen/other')).toEqual([]);
  expect(current('/auftraege/AUF-1')).toEqual(['/auftraege']);
});

test.each([...Constants.public.Enums.org_role])(
  'the %s sidebar leaves the weekly numbers to the start page and the own qualifications to the profile',
  (role) => {
    const links = navItemsFor(role);
    const marked = (route: string) =>
      links.filter((item) => isNavItemActive(item, route)).map((item) => item.href);
    expect(links.map((item) => item.href)).not.toContain('/kennzahlen');
    expect(links.map((item) => item.href)).not.toContain('/qualifikationen');
    // Only an admin reaches the weekly numbers.
    if (role === 'admin') expect(marked('/kennzahlen')).toEqual(['/dashboard']);
    expect(marked('/qualifikationen')).toEqual([]);
  },
);

test('WerkFlow KI joins the area of the link it follows', () => {
  const tasks = navItemsFor('employee').find(({ href }) => href === '/aufgaben');
  expect(tasks?.group).toBe(aiNavEntry([]).group);
});

test('a field worker reads one area of their own, the calendar first', () => {
  expect(areas('employee')).toEqual([
    ['Start', ['/dashboard', '/aufgaben']],
    ['Meine Arbeit', ['/kalender', '/auftraege', '/zeiterfassung', '/inventar']],
  ]);
});

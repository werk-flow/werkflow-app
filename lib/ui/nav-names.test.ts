import { expect, test } from 'bun:test';

import { navItemsFor } from '@/components/sidebar/sidebar-nav-items';
import type { OrgRole } from '@/lib/roles';

// Rule test: one place has one name per role, everywhere the navigation shows it
// (werk-flow/werkflow-planning#848). A member whose role is unknown gets no name, so the
// shell draws a placeholder instead of another role's word.

const names = (role: OrgRole | undefined): (string | null | undefined)[] =>
  ['/dashboard', '/auftraege', '/inventar'].map(
    (href) => navItemsFor(role).find((item) => item.href === href)?.label,
  );

test('the field worker and the office each read their own names', () => {
  expect(names('admin')).toEqual(['Start', 'Aufträge', 'Inventar']);
  expect(names('buero')).toEqual(['Start', 'Aufträge', 'Inventar']);
  expect(names('employee')).toEqual(['Heute', 'Meine Aufträge', 'Lager']);
});

test('an unknown role names none of them, and every other link keeps its name', () => {
  expect(names(undefined)).toEqual([null, null, null]);
  const unnamed = navItemsFor(undefined).filter((item) => item.label === null);
  expect(unnamed.map((item) => item.href).toSorted()).toEqual(['/auftraege', '/dashboard', '/inventar']);
});

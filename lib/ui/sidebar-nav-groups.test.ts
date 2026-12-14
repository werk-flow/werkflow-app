import { expect, test } from 'bun:test';

import { aiNavEntry } from '@/components/sidebar/ai-nav-entry';
import { navItemsFor } from '@/components/sidebar/sidebar-nav-items';

// Rule test: every sidebar link sits in a group, so the sidebar reads as a few named areas
// instead of one flat list (werk-flow/werkflow-planning#912, owner rule O13). The groups are the
// new sidebar's (werk-flow/werkflow-planning#857): it gives each link its `group`, empties this
// list, and then makes `group` a required field, so an ungrouped link no longer type-checks.

/** Links without a group yet, in the order of sidebar-nav-items.ts, then WerkFlow KI. Shrink-only. */
const UNGROUPED_LINKS: readonly string[] = [
  '/dashboard',
  '/aufgaben',
  '/kalender',
  '/zeiterfassung',
  '/qualifikationen',
  '/anfragen',
  '/auftraege',
  '/dokumente',
  '/inventar',
  '/angebote',
  '/rechnungen',
  '/service/faelle',
  '/arbeitsvorlagen',
  '/mitarbeiter',
  '/kunden',
  '/kennzahlen',
  '/ki',
];

test('every sidebar link has a group, except the listed ungrouped ones', () => {
  // The admin sees every link the sidebar has; the server adds WerkFlow KI's in a released organization.
  const links = [...navItemsFor('admin'), aiNavEntry([])];
  const ungrouped = links.filter((link) => !('group' in link)).map((link) => link.href);
  // A grouped link must leave the list, so the list never names one that has its group.
  expect(ungrouped, 'a new link carries a group; a grouped link leaves UNGROUPED_LINKS').toEqual([
    ...UNGROUPED_LINKS,
  ]);
});

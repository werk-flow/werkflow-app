import { expect, type Locator } from '@playwright/test';
import { acceptanceSet } from '../acceptance-sets';

/** A search that matches no customer of the test world. */
async function searchWithoutMatch(scope: Locator): Promise<void> {
  await scope.getByLabel('Kunden durchsuchen').fill('Zzz kein Treffer');
  await expect(scope.getByText('Keine Kunden gefunden')).toBeVisible();
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'], view: { kind: 'page' } } as const;
const empty = { role: 'admin', session: 'outsider', ...both } as const;

// The look of empty and failed regions, and the next step as a button, werk-flow/werkflow-planning#859.
acceptanceSet({
  id: 'empty-states-2026-12-16',
  captures: [
    { id: 'admin-auftraege-leer', route: '/auftraege', ...empty },
    { id: 'admin-kunden-leer', route: '/kunden', ...empty },
    { id: 'admin-kunden-gefiltert', role: 'admin', route: '/kunden', act: searchWithoutMatch, ...both },
    { id: 'admin-angebote-leer', route: '/angebote', ...empty },
    { id: 'admin-inventar-leer', route: '/inventar', ...empty },
    { id: 'admin-wartung-leer', route: '/service/wartung', ...empty },
    { id: 'employee-aufgaben', role: 'employee', route: '/aufgaben', ...both },
    {
      id: 'admin-dashboard-error',
      role: 'admin',
      route: '/dashboard',
      state: 'error',
      ...both,
      widths: [1280],
    },
  ],
  standalone: [],
});

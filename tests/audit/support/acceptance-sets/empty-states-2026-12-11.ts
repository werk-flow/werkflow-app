import { expect, type Locator } from '@playwright/test';
import { acceptanceSet } from '../acceptance-sets';

/** A search that matches no customer of the test world. */
async function searchWithoutMatch(scope: Locator): Promise<void> {
  await scope.getByLabel('Kunden durchsuchen').fill('Zzz kein Treffer');
  await expect(scope.getByText('Keine Kunden gefunden')).toBeVisible();
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'], view: { kind: 'page' } } as const;

// Empty states say why and what next, werk-flow/werkflow-planning#917.
acceptanceSet({
  id: 'empty-states-2026-12-11',
  captures: [
    { id: 'admin-kunden-leer', role: 'admin', route: '/kunden', session: 'outsider', ...both },
    { id: 'admin-kunden-gefiltert', role: 'admin', route: '/kunden', act: searchWithoutMatch, ...both },
    { id: 'employee-aufgaben', role: 'employee', route: '/aufgaben', ...both },
  ],
  standalone: [],
});

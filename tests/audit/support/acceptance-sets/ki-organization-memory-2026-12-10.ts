import { expect, type Locator } from '@playwright/test';
import { type KiRole, kiOrganizationFor, kiOrganizationMemoryPage } from '../../../golden/support/db/ki';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';

/**
 * werk-flow/werkflow-planning#539 of 2026-12-10: „Was WerkFlow KI über den
 * Betrieb weiß“ with two waiting proposals and their diff, and the rules taken
 * back to a kept version, for Admin and Büro; the proposal in Büro's Aufgaben.
 */
const asMember = (role: KiRole) => async (world: TestWorld) => {
  const ki = await kiOrganizationFor(world);
  return { user: ki.users[role], organizationId: ki.organizationId };
};
const shows = (text: string) => async (scope: Locator) => {
  await expect(scope.page().getByText(text).first()).toBeVisible();
};
const page = (role: KiRole, id: string, text: string) =>
  ({
    id,
    role,
    route: '/einstellungen/organisation/ki-wissen',
    view: { kind: 'page' },
    account: asMember(role),
    destination: kiOrganizationMemoryPage,
    act: shows(text),
    widths: [1280, 375],
    schemes: ['light', 'dark'],
  }) as const;

acceptanceSet({
  id: 'ki-organization-memory-2026-12-10',
  captures: [
    page('buero', 'buero-vorschlaege', 'Entfällt:'),
    page('admin', 'admin-zurueckgeholt', 'Zurückgeholt'),
    {
      ...page('buero', 'buero-aufgaben', 'Vorschlag für das Wissen des Betriebs: Regeln'),
      route: '/aufgaben',
      destination: async (world: TestWorld) => {
        await kiOrganizationMemoryPage(world);
        return { route: '/aufgaben' };
      },
    },
  ],
  standalone: [],
});

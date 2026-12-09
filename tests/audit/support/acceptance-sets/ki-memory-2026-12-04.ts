import { expect, type Locator } from '@playwright/test';
import {
  type KiRole,
  kiMemoryPage,
  kiOrganizationFor,
  kiThreadWithMemoryCard,
} from '../../../golden/support/db/ki';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';

/**
 * werk-flow/werkflow-planning#538 of 2026-12-04: WerkFlow KI's card for a
 * change of the person's note, waiting with its diff in place of the
 * composer, and „Was WerkFlow KI sich merkt“ empty (employee), with notes
 * (Büro) and after a version was taken back (Admin).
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
    route: '/ki/gedaechtnis',
    view: { kind: 'page' },
    account: asMember(role),
    destination: (world: TestWorld) => kiMemoryPage(world, role),
    act: shows(text),
    widths: [1280, 375],
    schemes: ['light', 'dark'],
  }) as const;

acceptanceSet({
  id: 'ki-memory-2026-12-04',
  captures: [
    {
      ...page('buero', 'buero-karte-merken', 'Neu'),
      route: '/ki',
      destination: kiThreadWithMemoryCard,
      act: shows('WerkFlow KI möchte sich das merken. Erst wenn du bestätigst, ändert sich die Notiz.'),
    },
    page('employee', 'employee-notiz-leer', 'Noch keine Notiz'),
    page('buero', 'buero-notiz-fassungen', 'Frühere Fassungen'),
    page('admin', 'admin-notiz-zurueckgeholt', 'Von dir zurückgeholt'),
  ],
  standalone: [],
});

import { expect, type Locator } from '@playwright/test';
import { type KiRole, kiOrganizationFor } from '../../../golden/support/db/ki';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';

/**
 * werk-flow/werkflow-planning#542 of 2026-12-11: a new WerkFlow KI chat with
 * the first-contact notes of the person's role (B20, decision 48): the office's
 * for Admin and Büro, the field's for an employee. Plain, from registry
 * components, under the UI freeze; the overhaul redoes it.
 */
const asMember = (role: KiRole) => async (world: TestWorld) => {
  const ki = await kiOrganizationFor(world);
  return { user: ki.users[role], organizationId: ki.organizationId };
};
// The greeting stands on the base too, so the same capture takes the image before the change; since
// werk-flow/werkflow-planning#862 it greets by the Berlin hour.
const showsGreeting = async (scope: Locator) => {
  await expect(
    scope
      .page()
      .getByText(/^(Hallo, ich bin WerkFlow KI\.|Guten (Morgen|Tag|Abend)\b)/)
      .filter({ visible: true }),
  ).toBeVisible();
};
const newChat = (role: KiRole) =>
  ({
    id: `${role}-erster-kontakt`,
    role,
    route: '/ki',
    view: { kind: 'page' },
    account: asMember(role),
    act: showsGreeting,
    widths: [1280, 375],
    schemes: ['light', 'dark'],
  }) as const;

acceptanceSet({
  id: 'ki-first-contact-2026-12-11',
  captures: [newChat('buero'), newChat('employee')],
  standalone: [],
});

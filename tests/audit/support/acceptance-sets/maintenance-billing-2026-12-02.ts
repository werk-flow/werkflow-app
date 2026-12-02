import { expect, type Locator } from '@playwright/test';
import type { TestWorld } from '../../../golden/support/world';
import { seedMaintenanceBillingVisit } from '../../../golden/support/db/maintenance-billing';
import { acceptanceSet } from '../acceptance-sets';
import { surfaceFixture } from '../surface-fixtures';
import { testBusinessDate } from '../../../../lib/testing/runner/business-date';
import { worldName } from '../../../../lib/testing/seed-world-plan';

// werk-flow/werkflow-planning#474: completed visits, settlement and the three reasoned office decisions.
async function billingPage(world: TestWorld, role = 'admin', settled = false) {
  const jobNumber = worldName(`Abrechnung Sonnenberg ${role} ${settled ? 'erledigt' : 'offen'}`, world.runId);
  await surfaceFixture(world, `service.billing-capture-${role}-${settled}`, async () => {
    const visit = await seedMaintenanceBillingVisit({
      orgId: world.orgId,
      actorId: world.users.admin.id,
      customerName: jobNumber,
      jobNumber,
      businessDate: testBusinessDate(),
      settled,
    });
    return visit.planNumber;
  });
  return {
    route: `/service/wartung?q=${jobNumber}${settled ? '&billingState=settled' : ''}`,
    heading: 'Wartung',
  };
}

async function openBilling(scope: Locator): Promise<void> {
  await scope.getByRole('tab', { name: 'Abrechnung', exact: false }).click();
  await expect(scope.getByRole('button', { name: 'Offen 1', exact: true })).toBeVisible();
  await scope.getByRole('button', { name: 'In Sykasoft abgerechnet', exact: true }).scrollIntoViewIfNeeded();
}

async function settledBilling(scope: Locator): Promise<void> {
  await scope.getByRole('tab', { name: 'Abrechnung', exact: false }).click();
  await expect(scope.getByRole('button', { name: 'Zurücknehmen', exact: true })).toBeVisible();
  await scope.getByRole('button', { name: 'Zurücknehmen', exact: true }).scrollIntoViewIfNeeded();
}

acceptanceSet({
  id: 'maintenance-billing-2026-12-02',
  captures: [
    {
      id: 'admin-offen',
      role: 'admin',
      route: '/service/wartung',
      view: { kind: 'page' },
      destination: billingPage,
      act: openBilling,
      widths: [375, 1280],
      schemes: ['light', 'dark'],
    },
    {
      id: 'admin-erledigt',
      role: 'admin',
      route: '/service/wartung',
      view: { kind: 'page' },
      destination: (world) => billingPage(world, 'admin', true),
      act: settledBilling,
      widths: [375, 1280],
      schemes: ['light', 'dark'],
    },
    {
      id: 'buero-offen',
      role: 'buero',
      route: '/service/wartung',
      view: { kind: 'page' },
      destination: (world) => billingPage(world, 'buero'),
      act: openBilling,
      widths: [375, 1280],
      schemes: ['light', 'dark'],
    },
    {
      id: 'buero-erledigt',
      role: 'buero',
      route: '/service/wartung',
      view: { kind: 'page' },
      destination: (world) => billingPage(world, 'buero', true),
      act: settledBilling,
      widths: [375, 1280],
      schemes: ['light', 'dark'],
    },
    ...(['service.billing-sykasoft', 'service.billing-exempt', 'service.billing-reverse'] as const).map(
      (opener) => ({
        id: opener.replace('service.', ''),
        role: 'admin' as const,
        route: '/service/wartung' as const,
        view: { kind: 'dialog' as const, opener },
        widths: [375, 1280] as const,
        schemes: ['light', 'dark'] as const,
      }),
    ),
  ],
  standalone: [],
});

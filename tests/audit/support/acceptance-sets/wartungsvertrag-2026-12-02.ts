import type { Locator } from '@playwright/test';
import { addLocalMonthsClamped, formatBerlinLocalDate } from '../../../../lib/date-time/berlin';
import { seedCustomer } from '../../../golden/support/db/customers';
import {
  seedInstalledEquipment,
  seedMaintenanceCoverage,
  seedMaintenancePlan,
} from '../../../golden/support/db/service';
import { seedPublishedWorkTemplate } from '../../../golden/support/db/work';
import { maintenanceTab } from '../../../golden/support/steps/service';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type OpenSet } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

const HOUSES = ['Lindenhof 1', 'Lindenhof 2'] as const;

/**
 * A customer with two houses, one Wartungsvertrag for both and a plan in each
 * house assigned to it. Returns the customer's name, which the Wartung search finds.
 */
function seedContractWithTwoHouses(world: TestWorld): Promise<string> {
  return surfaceFixture(world, 'service.contract-two-houses', async () => {
    const name = `Hausverwaltung Lindenhof ${world.runId}`;
    const actor = { orgId: world.orgId, actorId: world.users.admin.id };
    const today = formatBerlinLocalDate(new Date());
    const customer = await seedCustomer({
      ...actor,
      name,
      sites: HOUSES.map((house, index) => ({
        name: house,
        street: `Lindenstraße ${index + 1}`,
        postalCode: '10115',
        city: 'Berlin',
        isPrimary: index === 0,
      })),
    });
    const template = await seedPublishedWorkTemplate({
      ...actor,
      name: `Heizungswartung ${world.runId}`,
      targetType: 'job',
      items: [{ content: 'Anlage fachgerecht warten' }],
    });
    const contract = await seedMaintenanceCoverage({
      ...actor,
      clientId: customer.clientId,
      siteId: null,
      reference: 'Altvertrag 4711',
      validFrom: today,
      validUntil: addLocalMonthsClamped(today, 12),
    });
    for (const [index, house] of HOUSES.entries()) {
      const siteId = customer.siteIds.get(house);
      if (!siteId) throw new Error(`Seeded customer ${name} has no house ${house}.`);
      const equipment = await seedInstalledEquipment({
        ...actor,
        clientId: customer.clientId,
        siteId,
        name: `Gasbrennwertkessel ${house}`,
      });
      await seedMaintenancePlan({
        ...actor,
        clientId: customer.clientId,
        siteId,
        templateVersionId: template.versionId,
        equipmentIds: [equipment.id],
        effectiveFromDate: today,
        firstDueDate: addLocalMonthsClamped(today, 1 + index),
        intervalMonths: index === 0 ? 6 : 12,
        businessDate: today,
        coverageId: contract.id,
      });
    }
    return name;
  });
}

/** The Wartung page searched for the customer; unencoded, as the opened page's URL decodes. */
async function contractWorkspace(world: TestWorld): Promise<SurfaceDestination> {
  return { route: `/service/wartung?q=${await seedContractWithTwoHouses(world)}` };
}

function openTab(tab: 'plans' | 'coverages') {
  return async (scope: Locator): Promise<void> => {
    await maintenanceTab(scope.page(), tab).click();
  };
}

type SetCapture = OpenSet['captures'][number];

/**
 * werk-flow/werkflow-planning#473 of 2026-12-02: a Wartungsvertrag for all
 * houses of a customer in the „Verträge“ list, the plan cards naming it with
 * „Vertrag zuordnen“, the create dialog with the optional Einsatzort, and the
 * assignment dialog. The screens before the change are the `service-wartung`
 * visual references on `main`.
 */
function roleCaptures(role: 'admin' | 'buero'): SetCapture[] {
  const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
  const workspace = { role, route: '/service/wartung', destination: contractWorkspace, ...both } as const;
  return [
    { id: `${role}-vertraege`, ...workspace, view: { kind: 'page' }, act: openTab('coverages') },
    { id: `${role}-plaene`, ...workspace, view: { kind: 'page' }, act: openTab('plans') },
  ];
}

acceptanceSet({
  id: 'wartungsvertrag-2026-12-02',
  captures: [
    ...roleCaptures('admin'),
    ...roleCaptures('buero'),
    {
      id: 'admin-vertrag-erfassen',
      role: 'admin',
      route: '/service/wartung',
      view: { kind: 'dialog', opener: 'service.coverage' },
      widths: [1280, 375],
      schemes: ['light', 'dark'],
    },
    {
      id: 'admin-vertrag-zuordnen',
      role: 'admin',
      route: '/service/wartung',
      view: { kind: 'dialog', opener: 'service.plan-contract' },
      widths: [1280, 375],
      schemes: ['light', 'dark'],
    },
  ],
  standalone: [],
});

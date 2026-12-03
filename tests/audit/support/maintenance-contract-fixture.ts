import { addLocalMonthsClamped, formatBerlinLocalDate } from '../../../lib/date-time/berlin';
import {
  readMaintenanceContract,
  type PersistedMaintenanceContract,
} from '../../golden/support/db/maintenance-contract';
import { createAdminClient } from '../../golden/support/db/shared';
import { seedCustomer } from '../../golden/support/db/customers';
import {
  seedInstalledEquipment,
  seedMaintenanceCoverage,
  seedMaintenancePlan,
} from '../../golden/support/db/service';
import { seedPublishedWorkTemplate } from '../../golden/support/db/work';
import type { TestWorld } from '../../golden/support/world';
import { surfaceFixture } from './surface-fixtures';

/** Synthetic contract used by layout and acceptance checks, full or without plans. */
export async function prepareMaintenanceContract(
  world: TestWorld,
  full = true,
): Promise<PersistedMaintenanceContract> {
  let number: string;
  if (world.auditGroup === 'visual/references.spec.ts') {
    const { data } = await createAdminClient()
      .from('maintenance_coverages')
      .select('coverage_number')
      .eq('organization_id', world.orgId)
      .eq('reference', 'Altvertrag 4711')
      .maybeSingle()
      .throwOnError();
    number = data?.coverage_number ?? (await seedContract(world, full, formatBerlinLocalDate(new Date())));
  } else {
    number = await surfaceFixture(world, `service.contract-detail-${full ? 'full' : 'empty'}`, () =>
      seedContract(world, full, formatBerlinLocalDate(new Date())),
    );
  }
  return readMaintenanceContract(world.orgId, number);
}

async function seedContract(world: TestWorld, full: boolean, today: string): Promise<string> {
  const actor = { orgId: world.orgId, actorId: world.users.admin.id };
  const houses = ['Lindenhof 1', 'Lindenhof 2'];
  const customer = await seedCustomer({
    ...actor,
    name: 'Hausverwaltung Lindenhof GmbH',
    sites: houses.map((name, i) => ({
      name,
      street: `Lindenstraße ${i + 1}`,
      postalCode: '10115',
      city: 'Berlin',
      isPrimary: i === 0,
    })),
  });
  const contract = await seedMaintenanceCoverage({
    ...actor,
    clientId: customer.clientId,
    siteId: null,
    reference: 'Altvertrag 4711',
    validFrom: today,
    validUntil: addLocalMonthsClamped(today, 12),
    operationalNote: 'Zugang zum Technikraum mit der Hausverwaltung abstimmen.',
  });
  if (!full) return contract.coverageNumber;
  const template = await seedPublishedWorkTemplate({
    ...actor,
    name: 'Heizungswartung',
    targetType: 'job',
    items: [{ content: 'Anlage fachgerecht warten' }],
  });
  // Attach names and devices in the page's site-id order; random ids must not reorder a reference.
  for (const [i, siteId] of [...customer.siteIds.values()].toSorted().entries()) {
    const house = `Lindenhof ${i + 1}`;
    await createAdminClient()
      .from('client_sites')
      .update({ name: house })
      .eq('organization_id', world.orgId)
      .eq('id', siteId)
      .throwOnError();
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
      firstDueDate: addLocalMonthsClamped(today, i + 1),
      intervalMonths: i === 0 ? 6 : 12,
      businessDate: today,
      coverageId: contract.id,
    });
  }
  return contract.coverageNumber;
}

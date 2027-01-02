import { seedCompletedMaintenanceVisit } from '../../golden/support/db/maintenance-visits';
import { seedCustomer } from '../../golden/support/db/customers';
import { seedInstalledEquipment, seedMaintenancePlan } from '../../golden/support/db/service';
import { seedPublishedWorkTemplate } from '../../golden/support/db/work';
import { surfaceFixture, type SurfaceContext } from './surface-fixtures';

/**
 * The loading page leaves room for six due visits and three completed ones without a bill. The company has
 * no maintenance otherwise, so its lists would end in the short empty state and pull up the section below.
 * Each completed visit's yearly plan brings its next due visit; three more plans bring the other three.
 */
export async function giveMaintenanceItsOrdinaryWork({ world, businessDate }: SurfaceContext): Promise<void> {
  await surfaceFixture(world, 'service.ordinary-maintenance', async () => {
    const actor = { orgId: world.orgId, actorId: world.users.admin.id };
    for (const [index, customerName] of ['Familie Nowak', 'Familie Fischer', 'Familie Brandt'].entries())
      await seedCompletedMaintenanceVisit({
        ...actor,
        customerName,
        jobNumber: `AUF-2026-091${index}`,
        businessDate,
      });
    const site = 'Heizraum';
    const customer = await seedCustomer({
      ...actor,
      name: 'Familie Seidel',
      sites: [{ name: site, street: 'Hofweg 2', postalCode: '10117', city: 'Berlin', isPrimary: true }],
    });
    const siteId = customer.siteIds.get(site);
    if (!siteId) throw new Error('The maintenance customer has no work site.');
    const location = { clientId: customer.clientId, siteId };
    const template = await seedPublishedWorkTemplate({
      ...actor,
      name: 'Heizungswartung',
      targetType: 'job',
      items: [{ content: 'Anlage fachgerecht warten' }],
    });
    for (const name of ['Gastherme', 'Wärmepumpe', 'Lüftung']) {
      const equipment = await seedInstalledEquipment({ ...actor, ...location, name });
      await seedMaintenancePlan({
        ...actor,
        ...location,
        templateVersionId: template.versionId,
        equipmentIds: [equipment.id],
        effectiveFromDate: businessDate,
        firstDueDate: businessDate,
        intervalMonths: 24,
        businessDate,
      });
    }
    return customer.clientId;
  });
}

import { shiftIsoDateByDays } from '../../../../lib/personnel/types';
import { testBusinessDate } from '../../../../lib/testing/runner/business-date';
import { kiOrganizationFor } from '../../../golden/support/db/ki';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';
import { surfaceFixture } from '../surface-fixtures';
import { seedAutomations } from './automations';
import { seedBilling } from './billing';
import { seedAssistant } from './assistant';
import { seedCalendar } from './calendar';
import { seedCustomers } from './customers';
import { seedEvidence } from './evidence';
import { seedKnowledge } from './knowledge';
import { seedPeople } from './people';
import type { CompanyRecords, CompanySeed } from './records';
import { seedReports } from './reports';
import { seedSales } from './sales';
import { seedService } from './service';
import { seedSettings } from './settings';
import { seedStock } from './stock';
import { seedTime } from './time';
import { finishWork, seedWork } from './work';

/**
 * One made-up SHK company in the middle of an ordinary working day, the data
 * behind every screen a design review opens. It is the run's KI organization,
 * because the local test server releases WerkFlow KI for that one only. Every
 * date follows the run's business date, so there is always work today. The ids
 * of its rows land in `records`.
 */
export async function seedCompany(world: TestWorld, records: CompanyRecords): Promise<void> {
  let first = false;
  await surfaceFixture(world, 'company.attempt', async () => {
    first = true;
    return 'started';
  });
  // A second attempt would fail on the rows of the first and hide why that one stopped.
  if (!first) throw new Error('The company seed stopped earlier in this run; its first failure says why.');
  const { organizationId, users } = await kiOrganizationFor(world);
  const today = testBusinessDate();
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const seed: CompanySeed = {
    admin: createAdminClient(),
    world,
    organizationId: records.add('organization', 'company', organizationId),
    ownerId: records.add('user', 'karla', users.admin.id),
    officeId: records.add('user', 'konrad', users.buero.id),
    today,
    monday: shiftIsoDateByDays(today, -weekday),
    records,
  };
  records.add('user', 'kim', users.employee.id);
  // The cleanup finds an organization of a test run by the first words of its name.
  await seed.admin
    .from('organizations')
    .update({ name: 'Golden Test SHK Kirsch & Kirsch Wasser und Wärme' })
    .eq('id', organizationId)
    .throwOnError();
  await together(seedPeople(seed), seedCustomers(seed));
  await seedWork(seed);
  await together(seedCalendar(seed), seedStock(seed), seedReports(seed));
  await seedTime(seed);
  await seedEvidence(seed);
  // A completed maintenance visit needs the work report from seedEvidence.
  await seedService(seed);
  await finishWork(seed);
  await seedSales(seed);
  await together(seedAutomations(seed), seedBilling(seed), seedKnowledge(seed), seedAssistant(seed));
  await seedSettings(seed);
}

// Finish every outstanding write before a failed world can be cleaned up.
async function together(...writes: Promise<void>[]): Promise<void> {
  const results = await Promise.allSettled(writes);
  for (const result of results) if (result.status === 'rejected') throw result.reason;
}

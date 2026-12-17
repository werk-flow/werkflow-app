import { z } from '../../../../lib/zod';
import { shiftIsoDateByDays } from '../../../../lib/personnel/types';
import { testBusinessDate } from '../../../../lib/testing/runner/business-date';
import { kiOrganizationFor, type KiRole } from '../../../golden/support/db/ki';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestUser, TestWorld } from '../../../golden/support/world';
import { surfaceFixture } from '../surface-fixtures';
import { seedCalendar } from './calendar';
import { seedCustomers } from './customers';
import { seedPeople } from './people';
import { CompanyRecords, type CompanySeed } from './records';
import { finishWork, seedWork } from './work';

/**
 * One made-up SHK company in the middle of an ordinary working day, the data
 * behind every screen a design review opens. It is the run's KI organization,
 * because the local test server releases WerkFlow KI for that one only. Every
 * date follows the run's business date, so there is always work today.
 */
export type Company = {
  organizationId: string;
  users: Record<KiRole, TestUser>;
  today: string;
  records: CompanyRecords;
};

const savedRecords = z.record(z.string(), z.string());

/** The company of this run, seeded on the first call. */
export async function companyFor(world: TestWorld): Promise<Company> {
  const { organizationId, users } = await kiOrganizationFor(world);
  const saved = await surfaceFixture(world, 'company.records', async () => {
    let first = false;
    await surfaceFixture(world, 'company.attempt', async () => {
      first = true;
      return 'started';
    });
    // A second attempt would fail on the rows of the first and hide why that one stopped.
    if (!first) throw new Error('The company seed stopped earlier in this run; its first failure says why.');
    return JSON.stringify(await seedCompany(world, organizationId, users));
  });
  return {
    organizationId,
    users,
    today: testBusinessDate(),
    records: new CompanyRecords(savedRecords.parse(JSON.parse(saved))),
  };
}

async function seedCompany(
  world: TestWorld,
  organizationId: string,
  users: Record<KiRole, TestUser>,
): Promise<CompanyRecords> {
  const today = testBusinessDate();
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const seed: CompanySeed = {
    admin: createAdminClient(),
    world,
    organizationId,
    ownerId: users.admin.id,
    officeId: users.buero.id,
    today,
    monday: shiftIsoDateByDays(today, -weekday),
    records: new CompanyRecords({
      'user:karla': users.admin.id,
      'user:konrad': users.buero.id,
      'user:kim': users.employee.id,
    }),
  };
  // The cleanup finds an organization of a test run by the first words of its name.
  await seed.admin
    .from('organizations')
    .update({ name: 'Golden Test SHK Kirsch & Kirsch Wasser und Wärme' })
    .eq('id', organizationId)
    .throwOnError();
  await seedPeople(seed);
  await seedCustomers(seed);
  await seedWork(seed);
  await seedCalendar(seed);
  await finishWork(seed);
  return seed.records;
}

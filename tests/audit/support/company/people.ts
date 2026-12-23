import { randomUUID } from 'node:crypto';
import { countVacationDaysByYear } from '../../../../lib/vacation/balance';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { seedTeam } from '../../../golden/support/db/qualifications';
import { seedSchoolDay } from '../../../golden/support/db/school-days';
import { seedSicknessReport } from '../../../golden/support/db/sickness';
import { confirmP123DefaultPolicy } from '../../../golden/support/db/time-tracking';
import { getTargetContextForRecord } from '../../../golden/support/db/vacation';
import { createTestUser, goldenTestEmail } from '../../../golden/support/seed';
import type { TestUser, TestWorld } from '../../../golden/support/world';
import { day, workday, type CompanySeed, type CompanyRecords } from './records';

type Person = {
  key: string;
  firstName: string;
  lastName: string;
  number: string;
  since: string;
  employment: 'vollzeit' | 'teilzeit' | 'ausbildung';
  /** Minutes due from Monday to Friday. */
  week: readonly [number, number, number, number, number];
  vacationDays: number;
  street: string;
  mobile: string;
  /** How the person joins: with the KI organization, as a new member, or without app access. */
  access: 'founding' | 'member' | 'none';
};

const FULL = [495, 495, 495, 495, 420] as const;

const PEOPLE: readonly Person[] = [
  {
    key: 'karla',
    firstName: 'Karla',
    lastName: 'Kirsch',
    number: 'K-001',
    since: '2011-04-01',
    employment: 'vollzeit',
    week: FULL,
    vacationDays: 30,
    street: 'Ahornallee 88',
    mobile: '0171 3920011',
    access: 'founding',
  },
  {
    key: 'konrad',
    firstName: 'Konrad',
    lastName: 'Kirsch',
    number: 'K-002',
    since: '2014-09-01',
    employment: 'vollzeit',
    week: FULL,
    vacationDays: 30,
    street: 'Ahornallee 90',
    mobile: '0171 3920012',
    access: 'founding',
  },
  {
    key: 'kim',
    firstName: 'Kim',
    lastName: 'Kirsch',
    number: 'K-014',
    since: '2022-08-01',
    employment: 'vollzeit',
    week: FULL,
    vacationDays: 28,
    street: 'Buchenweg 17',
    mobile: '0171 3920024',
    access: 'founding',
  },
  {
    key: 'aleksandra',
    firstName: 'Aleksandra',
    lastName: 'Wojciechowska',
    number: 'K-006',
    since: '2016-03-15',
    employment: 'vollzeit',
    week: FULL,
    vacationDays: 30,
    street: 'Lange Straße 402',
    mobile: '0171 3920016',
    access: 'member',
  },
  {
    key: 'mehmet',
    firstName: 'Mehmet',
    lastName: 'Yıldırım',
    number: 'K-009',
    since: '2018-05-01',
    employment: 'vollzeit',
    week: FULL,
    vacationDays: 29,
    street: 'Hauptstraße 131',
    mobile: '0171 3920019',
    access: 'member',
  },
  {
    key: 'tobias',
    firstName: 'Tobias',
    lastName: 'Engelhardt',
    number: 'K-012',
    since: '2020-10-01',
    employment: 'teilzeit',
    week: [480, 480, 480, 480, 0],
    vacationDays: 24,
    street: 'Feldstraße 56',
    mobile: '0171 3920022',
    access: 'member',
  },
  {
    key: 'azubi',
    firstName: 'Jan-Philipp',
    lastName: 'Hohenberger-Schuster',
    number: 'K-017',
    since: '2025-08-01',
    employment: 'ausbildung',
    week: [480, 480, 480, 480, 480],
    vacationDays: 27,
    street: 'Am Weidenbach 9',
    mobile: '0171 3920027',
    access: 'member',
  },
  {
    key: 'rainer',
    firstName: 'Rainer',
    lastName: 'Großmann',
    number: 'K-004',
    since: '2012-02-01',
    employment: 'teilzeit',
    week: [360, 360, 360, 0, 0],
    vacationDays: 15,
    street: 'Birkenstraße 233',
    mobile: '0171 3920014',
    access: 'none',
  },
];

/** Everyone who works for the company, with an account each has and the records their pages show. */
export async function seedPeople(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, ownerId, records } = seed;
  for (const person of PEOPLE) {
    if (person.access === 'member')
      records.add('user', person.key, await addMember(seed, person.key, person.firstName, person.lastName));
    const details = {
      employee_number: person.number,
      entry_date: person.since,
      first_name: person.firstName,
      last_name: person.lastName,
      phone: person.mobile,
      street: person.street,
      postal_code: '51069',
      city: 'Köln',
      private_email: `${person.number.toLowerCase()}@beispiel.example`,
    };
    const saved =
      person.access === 'none'
        ? admin
            .from('employee_records')
            .insert({ ...details, organization_id: organizationId, created_by: ownerId })
        : admin
            .from('employee_records')
            .update(details)
            .eq('organization_id', organizationId)
            .eq('user_id', records.id('user', person.key));
    const { data: record } = await saved.select('id').single().throwOnError();
    records.add('employee', person.key, record.id);
  }
  const versions = PEOPLE.map((person) => ({
    person,
    columns: {
      organization_id: organizationId,
      employee_record_id: records.id('employee', person.key),
      valid_from: person.since,
      created_by: ownerId,
    },
  }));
  await admin
    .from('employment_conditions')
    .insert(
      versions.map(({ person, columns }) => ({
        ...columns,
        employment_type: person.employment,
        weekly_hours: person.week.reduce((sum, minutes) => sum + minutes, 0) / 60,
        vacation_days_per_year: person.vacationDays,
      })),
    )
    .throwOnError();
  await admin
    .from('work_schedules')
    .insert(
      versions.map(({ person, columns }) => ({
        ...columns,
        monday_minutes: person.week[0],
        tuesday_minutes: person.week[1],
        wednesday_minutes: person.week[2],
        thursday_minutes: person.week[3],
        friday_minutes: person.week[4],
        saturday_minutes: 0,
        sunday_minutes: 0,
      })),
    )
    .throwOnError();
  await seedTeams(seed);
  await seedCalendarRules(seed);
  await seedAbsences(seed);
}

/** How a member the seed adds signs in: an address of the run's own and the run's password. */
function memberSignIn(world: TestWorld, key: string): Pick<TestUser, 'email' | 'password'> {
  return { email: goldenTestEmail(`firma-${key}`, world.runId), password: `GgFirma!${world.runId}#2026` };
}

/** The account of a member the seed added, for a screen that person opens. */
export function memberAccount(world: TestWorld, records: CompanyRecords, key: string): TestUser {
  const person = PEOPLE.find((candidate) => candidate.key === key && candidate.access === 'member');
  if (!person) throw new Error(`„${key}“ joins the company without an account of their own.`);
  const { firstName, lastName } = person;
  return { id: records.id('user', key), ...memberSignIn(world, key), firstName, lastName };
}

async function addMember(
  seed: CompanySeed,
  key: string,
  firstName: string,
  lastName: string,
): Promise<string> {
  const user = { id: randomUUID(), ...memberSignIn(seed.world, key), firstName, lastName };
  await createTestUser(seed.admin, user);
  await seed.admin
    .from('organization_members')
    .insert({ organization_id: seed.organizationId, user_id: user.id, role: 'employee' })
    .throwOnError();
  return user.id;
}

async function seedTeams(seed: CompanySeed): Promise<void> {
  const retired = await seedTeam({
    organizationId: seed.organizationId,
    actorUserId: seed.ownerId,
    name: 'Baustelle Waschraum',
    description: 'Montage in den Ferien',
  });
  await seed.admin
    .rpc('dissolve_team', {
      p_actor_id: seed.ownerId,
      p_organization_id: seed.organizationId,
      p_team_id: retired,
      p_reason: 'Umbau abgeschlossen',
    })
    .throwOnError();
  for (const { name, description, members } of [
    {
      name: 'Heizung und Wärmepumpen',
      description: 'Große Baustellen und Heizungstausch',
      members: ['aleksandra', 'azubi', 'rainer'],
    },
    {
      name: 'Badplanung',
      description: 'Besetzung nach dem nächsten Lehrgang',
      members: [],
    },
    {
      name: 'Kundendienst',
      description: 'Wartung, Störungen und kleine Reparaturen',
      members: ['kim', 'mehmet', 'tobias'],
    },
  ]) {
    const team = await seedTeam({
      organizationId: seed.organizationId,
      actorUserId: seed.ownerId,
      name,
      description,
    });
    for (const key of members)
      await seed.admin
        .rpc(
          'add_team_membership',
          rpcArgs('add_team_membership', {
            p_actor_id: seed.ownerId,
            p_organization_id: seed.organizationId,
            p_team_id: team,
            p_employee_record_id: seed.records.id('employee', key),
            p_valid_from: day(seed, -200),
            p_valid_until: null,
          }),
        )
        .throwOnError();
  }
}

/** Holidays of North Rhine-Westphalia, the vocational school day and the confirmed time rules. */
async function seedCalendarRules(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, ownerId, records } = seed;
  await admin
    .from('organization_settings')
    .update({
      holiday_region: 'NW',
      holiday_region_history: [{ region: 'NW', effectiveFrom: '2025-01-01T00:00:00.000Z' }],
    })
    .eq('organization_id', organizationId)
    .throwOnError();
  await seedSchoolDay({
    organizationId,
    employeeRecordId: records.id('employee', 'azubi'),
    actorUserId: ownerId,
    rule: { kind: 'weekday', weekday: 1, startDate: day(seed, -90) },
  });
  await confirmP123DefaultPolicy({ organizationId, actorUserId: ownerId, effectiveFrom: day(seed, -120) });
}

/** The first and the last day of the owner's leave, when the office approves for them. */
export const ownerLeave = (seed: CompanySeed): readonly [string, string] => [
  workday(seed, 54),
  workday(seed, 58),
];

/** Vacation in every state the approvals and the calendar show, and one person who is ill today. */
async function seedAbsences(seed: CompanySeed): Promise<void> {
  await requestVacation(seed, 'kim', workday(seed, 24), workday(seed, 30), {
    comment: 'Skiurlaub mit den Kindern',
    approval: { by: seed.ownerId, comment: 'Schöne Tage! Mehmet übernimmt die Wartungen.' },
  });
  await requestVacation(seed, 'karla', ...ownerLeave(seed), {
    comment: 'Verlängertes Wochenende',
    approval: { by: seed.officeId, comment: null },
  });
  await requestVacation(seed, 'konrad', workday(seed, 10), workday(seed, 12), {
    comment: 'Silberhochzeit der Eltern',
    approval: { by: seed.ownerId, comment: null },
  });
  await requestVacation(seed, 'mehmet', workday(seed, 38), workday(seed, 48), {
    comment: 'Familienbesuch, die Flüge sind noch nicht gebucht.',
  });
  await requestVacation(seed, 'azubi', workday(seed, 17), workday(seed, 18), {
    comment: 'Führerscheinprüfung und Umzug',
  });
  await seedSicknessReport({
    organizationId: seed.organizationId,
    employeeRecordId: seed.records.id('employee', 'rainer'),
    reportedBy: seed.officeId,
    startDate: day(seed, -1),
    endDate: day(seed, 2),
  });
}

async function requestVacation(
  seed: CompanySeed,
  key: string,
  startDate: string,
  endDate: string,
  request: { comment: string; approval?: { by: string; comment: string | null } },
): Promise<void> {
  const employeeRecordId = seed.records.id('employee', key);
  const days = countVacationDaysByYear(
    { startDate, endDate, dayPortion: 'full' },
    await getTargetContextForRecord(seed.organizationId, employeeRecordId),
  );
  const { data: saved } = await seed.admin
    .rpc('create_vacation_request', {
      p_actor_id: seed.records.id('user', key),
      p_organization_id: seed.organizationId,
      p_employee_record_id: employeeRecordId,
      p_start_date: startDate,
      p_end_date: endDate,
      p_day_portion: 'full',
      p_comment: request.comment,
      p_preview_days_by_year: days,
    })
    .throwOnError();
  if (!request.approval) return;
  await seed.admin
    .rpc('decide_vacation_request', {
      p_actor_id: request.approval.by,
      p_organization_id: seed.organizationId,
      p_request_id: saved.id,
      p_decision: 'approve',
      p_comment: request.approval.comment ?? '',
      p_approved_days_by_year: days,
    })
    .throwOnError();
}

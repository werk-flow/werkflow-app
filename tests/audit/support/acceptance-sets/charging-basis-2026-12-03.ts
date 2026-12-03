import { randomUUID } from 'node:crypto';
import { getBusinessTodayIso } from '../../../../lib/date-time/berlin';
import { chargingInputsSchema, resolveChargingPricing } from '../../../../lib/orders/charging-basis';
import { seedCustomer } from '../../../golden/support/db/customers';
import { seedLeistung } from '../../../golden/support/db/price-catalog';
import { createAdminClient } from '../../../golden/support/db/shared';
import { getJobNumberById, seedJob, seedJobAssignment, seedProject } from '../../../golden/support/db/work';
import type { TestWorld } from '../../../golden/support/world';
import { stateCaptureId } from '../acceptance-state-plan';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

// Jobs, a customer and Leistungen of their own, so no other set or opener
// shares their names or numbers: „Ahorngrund“.
const CUSTOMER = 'Hausverwaltung Ahorngrund GmbH';
const EMPTY_JOB = 'Heizkörper tauschen Ahorngrund';
const AUFWAND_JOB = 'Rohrbruch Keller Ahorngrund';
const CHANGED_JOB = 'Badumbau Ahorngrund';
const PROJECT = 'Wohnanlage Ahorngrund';
const PROJECT_JOB = 'Strang 2 Ahorngrund';

/** The customer with its Kundenkondition: 5 % on Arbeit, 10 % on material and an own Anfahrt price. */
async function seedPricedCustomer(world: TestWorld): Promise<string> {
  const actorId = world.users.admin.id;
  const leistung = (n: number, name: string, kind: 'arbeit' | 'anfahrt', unit: string, cents: number) =>
    seedLeistung({
      orgId: world.orgId,
      actorId,
      leistungNumber: `AG-${world.runId}-${n}`,
      name: `${name} Ahorngrund`,
      kind,
      unit,
      prices: [{ validFrom: '2020-01-01', salePriceCents: cents, costRateCents: null }],
    });
  await leistung(1, 'Monteurstunde', 'arbeit', 'hour', 7_400);
  await leistung(2, 'Helferstunde', 'arbeit', 'hour', 5_600);
  const anfahrt = await leistung(3, 'Anfahrt Zone 1', 'anfahrt', 'flat_rate', 4_900);
  const { clientId } = await seedCustomer({
    orgId: world.orgId,
    actorId,
    name: `${CUSTOMER} ${world.runId}`,
  });
  await createAdminClient()
    .rpc('record_client_price_condition', {
      p_actor_id: actorId,
      p_organization_id: world.orgId,
      p_client_id: clientId,
      p_expected_version: 0,
      p_attempt_key: randomUUID(),
      p_valid_from: '2020-01-01',
      p_material_discount_tenths: 100,
      p_arbeit_discount_tenths: 50,
      p_anfahrt_discount_tenths: 0,
      p_leistung_prices: [{ leistungId: anfahrt, salePriceCents: 3_900 }],
    })
    .throwOnError();
  return clientId;
}

/** A job of the customer, with the world's employee on it; answers its number. */
async function seedCustomerJob(
  world: TestWorld,
  title: string,
  n: number,
  projectId?: string,
): Promise<{ id: string; number: string }> {
  const clientId = await surfaceFixture(world, 'acceptance.charging-basis-customer', () =>
    seedPricedCustomer(world),
  );
  const id = await seedJob({
    orgId: world.orgId,
    actorId: world.users.admin.id,
    jobNumber: `AG-${world.runId}-${n}`,
    title: `${title} ${world.runId}`,
    clientId,
    ...(projectId ? { projectId } : {}),
  });
  await seedJobAssignment({
    orgId: world.orgId,
    actorId: world.users.admin.id,
    jobId: id,
    userId: world.users.employee.id,
  });
  const number = await getJobNumberById(world.orgId, id);
  if (!number) throw new Error('The seeded job has no number.');
  return { id, number };
}

/** Records a version as the office's action does, with the day's rates resolved by the app's rule. */
async function record(world: TestWorld, jobId: string, version: number, kind: 'nach_aufwand' | 'festpreis') {
  const admin = createAdminClient();
  const today = getBusinessTodayIso();
  const { data } = await admin
    .rpc('get_work_charging_inputs', {
      p_organization_id: world.orgId,
      p_kind: 'job',
      p_work_id: jobId,
      p_on_date: today,
    })
    .throwOnError();
  await admin
    .rpc('record_work_charging_basis', {
      p_actor_id: version === 0 ? world.users.buero.id : world.users.admin.id,
      p_organization_id: world.orgId,
      p_work_kind: 'job',
      p_work_id: jobId,
      p_expected_version: version,
      p_attempt_key: randomUUID(),
      p_kind: kind,
      p_ordered_by_name: 'Erika Musterfrau',
      p_ordered_on: today,
      p_order_channel: version === 0 ? 'telefon' : 'email',
      p_note: version === 0 ? 'Rückruf vor 10 Uhr, Schlüssel beim Hausmeister.' : '',
      ...(kind === 'festpreis'
        ? {
            p_fixed_price_cents: 248_000,
            p_fixed_price_text: 'Badumbau komplett laut Aufmaß vom Vortag, ohne Fliesen.',
          }
        : { p_pricing: resolveChargingPricing(chargingInputsSchema.parse(data)) }),
      ...(version > 0 ? { p_reason: 'Die Kundin will nach dem Aufmaß einen Festpreis.' } : {}),
    })
    .throwOnError();
}

const page =
  (title: string, seed: (world: TestWorld) => Promise<string>) =>
  async (world: TestWorld): Promise<SurfaceDestination> => ({
    route: `/auftraege/${await surfaceFixture(world, `acceptance.charging-basis-${title}`, () => seed(world))}`,
    heading: `${title} ${world.runId}`,
  });

const emptyJob = page(EMPTY_JOB, async (world) => (await seedCustomerJob(world, EMPTY_JOB, 11)).number);
const aufwandJob = page(AUFWAND_JOB, async (world) => {
  const job = await seedCustomerJob(world, AUFWAND_JOB, 12);
  await record(world, job.id, 0, 'nach_aufwand');
  return job.number;
});
const changedJob = page(CHANGED_JOB, async (world) => {
  const job = await seedCustomerJob(world, CHANGED_JOB, 13);
  await record(world, job.id, 0, 'nach_aufwand');
  await record(world, job.id, 1, 'festpreis');
  return job.number;
});

/** The project of the customer with one job, recorded „nach Aufwand“; answers both numbers. */
const projectWork = async (world: TestWorld): Promise<{ projectNumber: string; jobNumber: string }> => {
  const projectNumber = `AGP-${world.runId}`;
  const jobNumber = await surfaceFixture(world, 'acceptance.charging-basis-project', async () => {
    const clientId = await surfaceFixture(world, 'acceptance.charging-basis-customer', () =>
      seedPricedCustomer(world),
    );
    const projectId = await seedProject({
      orgId: world.orgId,
      actorId: world.users.admin.id,
      projectNumber,
      name: `${PROJECT} ${world.runId}`,
      clientId,
    });
    const job = await seedCustomerJob(world, PROJECT_JOB, 14, projectId);
    await record(world, job.id, 0, 'nach_aufwand');
    return job.number;
  });
  return { projectNumber, jobNumber };
};

const projectPage = async (world: TestWorld): Promise<SurfaceDestination> => ({
  route: `/auftraege/projekt/${(await projectWork(world)).projectNumber}`,
  heading: `${PROJECT} ${world.runId}`,
});
const projectJobPage = async (world: TestWorld): Promise<SurfaceDestination> => {
  const { projectNumber, jobNumber } = await projectWork(world);
  return {
    route: `/auftraege/projekt/${projectNumber}/${jobNumber}`,
    heading: `${PROJECT_JOB} ${world.runId}`,
  };
};

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
const jobRoute = '/auftraege/[jobNumber]' as const;
const section = { view: { kind: 'page' }, reveal: 'Abrechnungsgrundlage', ...both } as const;

/**
 * werk-flow/werkflow-planning#389 of 2026-12-03: a job without an order and
 * its „Abrechnungsgrundlage“ for Admin and Büro, empty, „nach Aufwand“ and a
 * second version as Festpreis with the first below it, the dialog that records
 * it, also loading and failed; a project's empty section and a project job's
 * „nach Aufwand“; the field worker's work pack of the job shows none of it.
 * Before the change these pages had no such section.
 */
acceptanceSet({
  id: 'charging-basis-2026-12-03',
  captures: [
    {
      id: 'admin-abrechnungsgrundlage-leer',
      role: 'admin',
      route: jobRoute,
      destination: emptyJob,
      ...section,
    },
    {
      id: 'admin-abrechnungsgrundlage-erfassen',
      role: 'admin',
      route: jobRoute,
      view: { kind: 'dialog', opener: 'work.charging-basis' },
      ...both,
    },
    { id: 'admin-nach-aufwand', role: 'admin', route: jobRoute, destination: aufwandJob, ...section },
    { id: 'buero-festpreis-fassung-2', role: 'buero', route: jobRoute, destination: changedJob, ...section },
    ...(['loading', 'error'] as const).map(
      (state): SetCapture => ({
        id: stateCaptureId('buero-festpreis-fassung-2', state),
        role: 'buero',
        route: jobRoute,
        destination: changedJob,
        view: { kind: 'page' },
        state,
        ...both,
      }),
    ),
    {
      id: 'admin-projekt-abrechnungsgrundlage-leer',
      role: 'admin',
      route: '/auftraege/projekt/[projectNumber]',
      destination: projectPage,
      ...section,
    },
    {
      id: 'buero-projektauftrag-nach-aufwand',
      role: 'buero',
      route: '/auftraege/projekt/[projectNumber]/[jobNumber]',
      destination: projectJobPage,
      ...section,
    },
    {
      id: 'employee-ohne-abrechnungsgrundlage',
      role: 'employee',
      route: jobRoute,
      destination: changedJob,
      view: { kind: 'page' },
      ...both,
    },
  ],
  standalone: [],
});

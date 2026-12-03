import { randomUUID } from 'node:crypto';
import type { Locator } from '@playwright/test';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { seedConvertedOffer } from '../../../golden/support/db/offer-conversions';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

// Two offers of their own, so no other set or opener shares their names: one
// job with approved time before its first step, one whose step billed more
// time than a Zeitkorrektur left. Their own hourly Leistung, numbered first.
const OPEN_TITLE = 'Heizungswartung Birkenweg';
const CREDIT_TITLE = 'Heizungswartung Lärchenpfad';

/** The job an offer became. */
async function convertedJob(world: TestWorld, offerId: string): Promise<string> {
  const { data: order } = await createAdminClient()
    .from('orders')
    .select('job_id')
    .eq('organization_id', world.orgId)
    .eq('offer_id', offerId)
    .single()
    .throwOnError();
  if (!order.job_id) throw new Error('The converted offer has no job.');
  return order.job_id;
}

/** The Monteurstunde at 68 € with a cost rate of 42 €, numbered before every other Arbeit Leistung. */
async function seedHourlyRate(world: TestWorld): Promise<void> {
  await surfaceFixture(world, 'acceptance.billing-time.rate', async () => {
    const admin = createAdminClient();
    const id = randomUUID();
    await admin
      .from('leistungen')
      .insert({
        id,
        organization_id: world.orgId,
        leistung_number: '0-STD-BIRKE',
        name: 'Monteurstunde Birkenweg',
        kind: 'arbeit',
        unit: 'hour',
        tax_rate_basis_points: 1900,
      })
      .throwOnError();
    await admin
      .from('leistung_price_versions')
      .insert({
        organization_id: world.orgId,
        leistung_id: id,
        valid_from: '2026-01-01',
        sale_price_cents: 6800,
        cost_rate_cents: 4200,
      })
      .throwOnError();
    return id;
  });
}

/** The employee's approved work on the job, `daysAgo` from 07:00 for `minutes`, as an approved manual entry records it. */
async function seedApprovedWork(
  world: TestWorld,
  jobId: string,
  daysAgo: number,
  minutes: number,
): Promise<void> {
  const start = new Date(Date.now() - daysAgo * 86_400_000);
  start.setUTCHours(6, 0, 0, 0);
  const end = new Date(start.getTime() + minutes * 60_000);
  await createAdminClient()
    .from('time_entries')
    .insert(
      [start, end].map((instant, index) => ({
        organization_id: world.orgId,
        user_id: world.users.employee.id,
        job_id: jobId,
        entry_type: index === 0 ? 'clock_in' : 'clock_out',
        timestamp: instant.toISOString(),
        status: 'approved' as const,
        is_manual: true,
      })),
    )
    .throwOnError();
}

/** Step 1 billed 3 h of the employee's time at 68 €, before a Zeitkorrektur left 2,5 h. */
async function seedBilledTime(world: TestWorld, jobId: string): Promise<void> {
  const admin = createAdminClient();
  const { data: revision } = await admin
    .from('time_timeline_revisions')
    .select('revision')
    .eq('organization_id', world.orgId)
    .single()
    .throwOnError();
  await admin
    .rpc(
      'save_billing_step',
      rpcArgs('save_billing_step', {
        p_actor_id: world.users.buero.id,
        p_organization_id: world.orgId,
        p_kind: 'job',
        p_work_id: jobId,
        p_expected_steps: 0,
        p_attempt_key: randomUUID(),
        p_corrects_step_id: null,
        p_time_revision: revision.revision,
        p_positions: [
          {
            sourceKind: 'time',
            sourceId: `${jobId}:${world.users.employee.id}`,
            name: 'Arbeitszeit',
            quantity: '3',
            available: '3',
            decision: 'billable',
            reason: null,
            unitPriceCents: 6800,
            priceQuantity: 1,
            taxRateBasisPoints: 1900,
            amountCents: 20_400,
            unitLabel: 'Std',
          },
        ],
      }),
    )
    .throwOnError();
}

async function reviewPage(world: TestWorld, title: string, credited: boolean): Promise<SurfaceDestination> {
  await seedHourlyRate(world);
  const jobId = await surfaceFixture(
    world,
    `acceptance.billing-time.${credited ? 'credit' : 'open'}`,
    async () => {
      const id = await convertedJob(world, await seedConvertedOffer(world, title));
      if (credited) {
        await seedBilledTime(world, id);
        await seedApprovedWork(world, id, 3, 150);
      } else {
        await seedApprovedWork(world, id, 2, 285);
      }
      return id;
    },
  );
  return { route: `/auftraege/abrechnung/auftrag/${jobId}`, heading: `${title} ${world.runId}` };
}

/** „Arbeitszeit und Fahrtzeit“ in view, below the Auftragsumfang. */
async function timeSection(scope: Locator): Promise<void> {
  await scope.getByRole('region', { name: 'Arbeitszeit und Fahrtzeit' }).scrollIntoViewIfNeeded();
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
const route = '/auftraege/abrechnung/[targetType]/[targetId]' as const;

/**
 * werk-flow/werkflow-planning#662 of 2026-12-03: „Abrechnung prüfen“ with the
 * employee's approved time under „Arbeitszeit und Fahrtzeit“, prefilled at the
 * hourly rate, and after a Zeitkorrektur left less than a step billed, as its
 * credit, for Admin and Büro. Before the change the page had no such section.
 */
function officeCaptures(role: 'admin' | 'buero'): SetCapture[] {
  const page = { role, route, view: { kind: 'page' }, ...both } as const;
  return [
    {
      id: `${role}-zeit-offen`,
      ...page,
      destination: (world) => reviewPage(world, OPEN_TITLE, false),
      act: timeSection,
    },
    {
      id: `${role}-zeit-gutschrift`,
      ...page,
      destination: (world) => reviewPage(world, CREDIT_TITLE, true),
      act: timeSection,
    },
  ];
}

acceptanceSet({
  id: 'billing-time-2026-12-03',
  captures: [...officeCaptures('admin'), ...officeCaptures('buero')],
  standalone: [],
});

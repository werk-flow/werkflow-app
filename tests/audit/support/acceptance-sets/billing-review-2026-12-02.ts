import { randomUUID } from 'node:crypto';
import { expect, type Locator } from '@playwright/test';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { seedConvertedOffer } from '../../../golden/support/db/offer-conversions';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';
import { stateCaptureId } from '../acceptance-state-plan';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

// Two offers of their own, so no other set or opener shares their names: one
// job before its first billing step, one after it.
const OPEN_TITLE = 'Wärmepumpe Ulmenallee';
const STEPPED_TITLE = 'Wärmepumpe Espenring';

/** The job an offer became. */
async function convertedJob(world: TestWorld, offerId: string) {
  const admin = createAdminClient();
  const { data: order } = await admin
    .from('orders')
    .select('job_id')
    .eq('organization_id', world.orgId)
    .eq('offer_id', offerId)
    .single()
    .throwOnError();
  if (!order.job_id) throw new Error('The converted offer has no job.');
  return order.job_id;
}

async function reviewPage(world: TestWorld, title: string, stepped: boolean): Promise<SurfaceDestination> {
  const jobId = await surfaceFixture(
    world,
    `acceptance.billing-review.${stepped ? 'stepped' : 'open'}`,
    async () => {
      const id = await convertedJob(world, await seedConvertedOffer(world, title));
      if (stepped) await seedStep(world, id);
      return id;
    },
  );
  return { route: `/auftraege/abrechnung/auftrag/${jobId}`, heading: `${title} ${world.runId}` };
}

/** Step 1: the heat pump billable, 8 of 14,5 h Montage billable and 1 h excluded as Gewährleistung. */
async function seedStep(world: TestWorld, jobId: string): Promise<void> {
  const admin = createAdminClient();
  const { data: lines } = await admin
    .from('order_lines')
    .select('id, number, unit_price_cents, orders!inner(job_id)')
    .eq('organization_id', world.orgId)
    .eq('orders.job_id', jobId)
    .throwOnError();
  const line = (number: string) => {
    const found = lines.find((candidate) => candidate.number === number);
    if (!found?.unit_price_cents) throw new Error(`The order has no line ${number}.`);
    return found;
  };
  const position = (number: string, quantity: string, amountCents: number, reason: string | null = null) => ({
    sourceKind: 'auftragsumfang',
    sourceId: line(number).id,
    quantity,
    decision: reason ? 'excluded' : 'billable',
    reason,
    unitPriceCents: line(number).unit_price_cents,
    priceQuantity: 1,
    taxRateBasisPoints: 1900,
    amountCents,
    costCents: null,
  });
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
        p_positions: [
          position('1.3', '1', 1_095_000),
          position('2.1', '8', 54_400),
          position('2.1', '1', 6_800, 'Gewährleistung'),
        ],
      }),
    )
    .throwOnError();
}

/** The heat pump and 7,5 h Montage chosen as billable, before the save. */
async function filledStep(scope: Locator): Promise<void> {
  const choose = async (row: string, choice: string) => {
    await scope.getByRole('group', { name: row }).getByRole('combobox', { name: 'Entscheidung' }).click();
    await scope.page().getByRole('option', { name: choice, exact: true }).click();
  };
  await choose('1.3 Luft-Wasser-Wärmepumpe 7 kW', 'Abrechenbar');
  await choose('2.1 Montage und Inbetriebnahme', 'Abrechenbar');
  await scope
    .getByRole('group', { name: '2.1 Montage und Inbetriebnahme' })
    .getByRole('textbox', { name: /Menge/ })
    .fill('7,5');
}

/** The Montage excluded without a reason, saved: the reason field is marked and focused. */
async function exclusionWithoutReason(scope: Locator): Promise<void> {
  const row = scope.getByRole('group', { name: '2.1 Montage und Inbetriebnahme' });
  await row.getByRole('combobox', { name: 'Entscheidung' }).click();
  await scope.page().getByRole('option', { name: 'Ausschließen', exact: true }).click();
  await scope.getByRole('button', { name: 'Schritt speichern', exact: true }).click();
  await expect(row.getByRole('textbox', { name: /Grund/ })).toBeFocused();
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
const route = '/auftraege/abrechnung/[targetType]/[targetId]' as const;

/**
 * werk-flow/werkflow-planning#392 of 2026-12-02: „Abrechnung prüfen“ of a
 * converted job before its first step, filled, and after a step with an
 * excluded item, for Admin and Büro, a refused save and the loading state. The
 * page is new: before the change no screen showed it. Its failed read is the
 * server's RegionLoadError, which no browser read can provoke.
 */
function officeCaptures(role: 'admin' | 'buero'): SetCapture[] {
  const open = (world: TestWorld) => reviewPage(world, OPEN_TITLE, false);
  const stepped = (world: TestWorld) => reviewPage(world, STEPPED_TITLE, true);
  const page = { role, route, view: { kind: 'page' }, ...both } as const;
  return [
    { id: `${role}-abrechnung-offen`, ...page, destination: open },
    { id: `${role}-abrechnung-ausgefuellt`, ...page, destination: open, act: filledStep },
    { id: `${role}-abrechnung-nach-schritt`, ...page, destination: stepped },
    { id: `${role}-abrechnung-fehler`, ...page, destination: open, act: exclusionWithoutReason },
    {
      id: stateCaptureId(`${role}-abrechnung-offen`, 'loading'),
      ...page,
      destination: open,
      state: 'loading',
    },
  ];
}

acceptanceSet({
  id: 'billing-review-2026-12-02',
  captures: [...officeCaptures('admin'), ...officeCaptures('buero')],
  standalone: [],
});

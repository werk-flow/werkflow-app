import { randomUUID } from 'node:crypto';
import { expect, type Locator } from '@playwright/test';
import { draftAmounts, storedDraftLines } from '../../../../lib/invoices/amounts';
import { invoiceLineOfPosition } from '../../../../lib/invoices/billing-step-lines';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { seedConvertedOffer } from '../../../golden/support/db/offer-conversions';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

// Offers of their own, so no other set or opener shares their names: a job
// after its first billing step, and one whose step became a draft Rechnung.
const STEPPED_TITLE = 'Wärmepumpe Birkenweg';
const DRAFTED_TITLE = 'Wärmepumpe Lärchenhof';

/** Step 1 of the job an offer became: the heat pump and 8 h Montage billable, 1 h excluded. */
async function steppedJob(world: TestWorld, title: string): Promise<{ jobId: string; stepId: string }> {
  const admin = createAdminClient();
  const offerId = await seedConvertedOffer(world, title);
  const { data: order } = await admin
    .from('orders')
    .select('job_id')
    .eq('organization_id', world.orgId)
    .eq('offer_id', offerId)
    .single()
    .throwOnError();
  if (!order.job_id) throw new Error('The converted offer has no job.');
  const { data: lines } = await admin
    .from('order_lines')
    .select('id, number, unit_price_cents, orders!inner(job_id)')
    .eq('organization_id', world.orgId)
    .eq('orders.job_id', order.job_id)
    .throwOnError();
  const position = (number: string, quantity: string, amountCents: number, reason: string | null = null) => {
    const line = lines.find((candidate) => candidate.number === number);
    if (!line?.unit_price_cents) throw new Error(`The order has no line ${number}.`);
    return {
      sourceKind: 'auftragsumfang',
      sourceId: line.id,
      quantity,
      decision: reason ? 'excluded' : 'billable',
      reason,
      unitPriceCents: line.unit_price_cents,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      amountCents,
    };
  };
  const { data: step } = await admin
    .rpc(
      'save_billing_step',
      rpcArgs('save_billing_step', {
        p_actor_id: world.users.buero.id,
        p_organization_id: world.orgId,
        p_kind: 'job',
        p_work_id: order.job_id,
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
  const stepId = typeof step === 'object' && step && 'stepId' in step ? step.stepId : null;
  if (typeof stepId !== 'string') throw new Error('The billing step has no id.');
  return { jobId: order.job_id, stepId };
}

async function reviewPage(world: TestWorld): Promise<SurfaceDestination> {
  const jobId = await surfaceFixture(world, 'acceptance.invoice-from-step.stepped', async () => {
    return (await steppedJob(world, STEPPED_TITLE)).jobId;
  });
  return { route: `/auftraege/abrechnung/auftrag/${jobId}`, heading: `${STEPPED_TITLE} ${world.runId}` };
}

/** The draft Rechnung of step 1, as „Rechnung aus diesem Schritt“ creates it. */
async function draftPage(world: TestWorld): Promise<SurfaceDestination> {
  const invoiceId = await surfaceFixture(world, 'acceptance.invoice-from-step.drafted', async () => {
    const admin = createAdminClient();
    const { stepId } = await steppedJob(world, DRAFTED_TITLE);
    const { data: positions } = await admin
      .from('billing_step_positions')
      .select(
        'id, name, quantity, unit, unit_label, decision, unit_price_cents, price_quantity, tax_rate_basis_points, amount_cents',
      )
      .eq('organization_id', world.orgId)
      .eq('step_id', stepId)
      .eq('decision', 'billable')
      .order('position')
      .throwOnError();
    const lines = positions.flatMap((row) => {
      if (row.price_quantity !== 1) throw new Error('The seeded step prices per one unit.');
      const line = invoiceLineOfPosition({
        id: row.id,
        stepId,
        stepNumber: 1,
        sourceKind: 'auftragsumfang',
        sourceId: row.id,
        name: row.name,
        quantity: String(row.quantity),
        unit: row.unit,
        unitLabel: row.unit_label,
        decision: 'billable',
        exclusionReason: null,
        unitPriceCents: row.unit_price_cents,
        priceQuantity: 1,
        taxRateBasisPoints: row.tax_rate_basis_points,
        amountCents: row.amount_cents,
      });
      return line ? [line] : [];
    });
    const amounts = draftAmounts(lines);
    const { data } = await admin
      .rpc(
        'create_invoice_from_billing_step',
        rpcArgs('create_invoice_from_billing_step', {
          p_actor_id: world.users.buero.id,
          p_organization_id: world.orgId,
          p_attempt_key: randomUUID(),
          p_step_id: stepId,
          p_expected_steps: 1,
          p_kind: 'rechnung',
          p_lines: storedDraftLines(lines, amounts),
          p_totals: amounts.totals,
        }),
      )
      .throwOnError();
    return data;
  });
  return { route: `/rechnungen/${invoiceId}`, heading: 'Rechnungsentwurf' };
}

/** „Rechnung erstellen“ on step 1, its three choices open. */
async function openChoices(scope: Locator): Promise<void> {
  // The menu stays open from the previous width; it hides the page from the accessibility tree.
  const choice = scope.page().getByRole('menuitem', { name: 'Rechnung aus diesem Schritt', exact: true });
  if (!(await choice.isVisible())) await scope.getByRole('button', { name: 'Rechnung erstellen' }).click();
  await expect(choice).toBeVisible();
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;

/**
 * werk-flow/werkflow-planning#462 of 2026-12-03: „Rechnung erstellen“ on a
 * saved billing step with its choices, and the draft it opens, for Admin and
 * Büro. Before the change the step offered only „Korrektur erfassen“
 * (billing-review-2026-12-02, „nach-schritt“), and no draft came from a step.
 */
function officeCaptures(role: 'admin' | 'buero'): SetCapture[] {
  return [
    {
      id: `${role}-schritt-rechnung-erstellen`,
      role,
      route: '/auftraege/abrechnung/[targetType]/[targetId]',
      view: { kind: 'page' },
      destination: reviewPage,
      act: openChoices,
      ...both,
    },
    {
      id: `${role}-rechnung-aus-schritt`,
      role,
      route: '/rechnungen/[invoiceId]',
      view: { kind: 'page' },
      destination: draftPage,
      ...both,
    },
  ];
}

acceptanceSet({
  id: 'invoice-from-step-2026-12-03',
  captures: [...officeCaptures('admin'), ...officeCaptures('buero')],
  standalone: [],
});

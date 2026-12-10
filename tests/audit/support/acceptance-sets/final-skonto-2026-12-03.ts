import { randomUUID } from 'node:crypto';
import { getBusinessTodayIso } from '../../../../lib/date-time/berlin';
import { draftAmounts, storedDraftLines } from '../../../../lib/invoices/amounts';
import type { InvoiceLineValues } from '../../../../lib/invoices/types';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { INVOICE_SEED_SNAPSHOT, invoiceFixtureField } from '../../../golden/support/db/invoices';
import { seedConvertedOffer } from '../../../golden/support/db/offer-conversions';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

// Offers of their own, so no other set or opener shares their names.
const REACHED_TITLE = 'Wärmepumpe Holunderweg';
const REMOVED_TITLE = 'Wärmepumpe Schlehenhof';

// 2 % Skonto from 20 % Anzahlung, 5 % from 50 %.
const TIERS = [
  { prepaymentShareBasisPoints: 2000, skontoBasisPoints: 200 },
  { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 },
];

const line = (
  name: string,
  quantity: string,
  unitPriceCents: number,
  taxRateBasisPoints: 1900 | 700,
): InvoiceLineValues => ({
  name,
  description: '',
  quantity,
  unit: 'piece',
  unitPriceCents,
  priceQuantity: 1,
  taxRateBasisPoints,
});

// The whole work: 12.916,00 € at 19 % and 39,90 € at 7 %; the Anzahlung of 2.700,00 € is 20,8 % of it.
const WORK = [
  line('Luft-Wasser-Wärmepumpe 7 kW', '1', 1_095_000, 1900),
  line('Pufferspeicher 200 l', '1', 98_000, 1900),
  { ...line('Montage und Inbetriebnahme', '14.5', 6800, 1900), unit: 'hour' },
  line('Fachbuch Heizungstechnik', '1', 3990, 700),
];
const ANZAHLUNG = [line('Anzahlung 20 % laut Angebot', '1', 270_000, 1900)];

/** A draft of `kind` for the job, saved with `lines`; answers its id. */
async function savedDraft(
  world: TestWorld,
  work: { jobId: string; clientId: string },
  kind: 'anzahlungsrechnung' | 'schlussrechnung',
  lines: InvoiceLineValues[],
): Promise<string> {
  const admin = createAdminClient();
  const actor = { p_actor_id: world.users.buero.id, p_organization_id: world.orgId };
  const { data: created } = await admin
    .rpc(
      'create_invoice',
      rpcArgs('create_invoice', {
        ...actor,
        p_attempt_key: randomUUID(),
        p_client_id: work.clientId,
        p_work_kind: 'job',
        p_work_id: work.jobId,
        p_kind: kind,
      }),
    )
    .throwOnError();
  const invoiceId = invoiceFixtureField({ invoiceId: created }, 'invoiceId');
  const amounts = draftAmounts(lines);
  await admin
    .rpc('save_invoice_draft', {
      ...actor,
      p_invoice_id: invoiceId,
      p_expected_version: 1,
      p_attempt_key: randomUUID(),
      p_terms: {
        serviceStart: '2026-11-02',
        serviceEnd: '2026-11-27',
        paymentDueDays: 14,
        discountDays: null,
        discountBasisPoints: null,
        orderReference: '',
        buyerReference: '',
        openingText: '',
        closingText: '',
        linesCarrySources: true,
      },
      p_lines: storedDraftLines(lines, amounts),
      p_totals: amounts.totals,
    })
    .throwOnError();
  return invoiceId;
}

/**
 * The Schlussrechnung draft of a job whose offer agreed the tiers and whose
 * issued Anzahlung reached the 2 % tier; `removed` takes the Skonto off.
 */
async function finalDraft(world: TestWorld, title: string, removed: boolean): Promise<string> {
  const admin = createAdminClient();
  const offerId = await seedConvertedOffer(world, title, TIERS);
  const { data: order } = await admin
    .from('orders')
    .select('job_id, jobs!inner(client_id)')
    .eq('organization_id', world.orgId)
    .eq('offer_id', offerId)
    .single()
    .throwOnError();
  if (!order.job_id || !order.jobs.client_id) throw new Error('The converted offer has no job.');
  const work = { jobId: order.job_id, clientId: order.jobs.client_id };
  const anzahlungId = await savedDraft(world, work, 'anzahlungsrechnung', ANZAHLUNG);
  const { data: next } = await admin
    .rpc('get_invoice_next_number', { p_organization_id: world.orgId, p_invoice_id: anzahlungId })
    .throwOnError();
  await admin
    .rpc('issue_invoice', {
      p_actor_id: world.users.buero.id,
      p_organization_id: world.orgId,
      p_invoice_id: anzahlungId,
      p_expected_version: 2,
      p_attempt_key: randomUUID(),
      p_snapshot: INVOICE_SEED_SNAPSHOT,
      p_expected_number: invoiceFixtureField(next, 'nextInvoiceNumber'),
      p_expected_issue_date: getBusinessTodayIso(),
    })
    .throwOnError();
  const finalId = await savedDraft(world, work, 'schlussrechnung', WORK);
  if (removed) {
    await admin
      .rpc('set_invoice_prepayment_skonto', {
        p_actor_id: world.users.buero.id,
        p_organization_id: world.orgId,
        p_invoice_id: finalId,
        p_attempt_key: randomUUID(),
        p_removed: true,
      })
      .throwOnError();
  }
  return finalId;
}

const destination =
  (title: string, removed: boolean) =>
  async (world: TestWorld): Promise<SurfaceDestination> => {
    const key = removed ? 'acceptance.final-skonto.removed' : 'acceptance.final-skonto.reached';
    const invoiceId = await surfaceFixture(world, key, () => finalDraft(world, title, removed));
    return { route: `/rechnungen/${invoiceId}`, heading: 'Schlussrechnung' };
  };

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;

/**
 * werk-flow/werkflow-planning#650 of 2026-12-03: a Schlussrechnung draft
 * whose Anzahlung reached the 2 % tier, with the Skonto per VAT rate and the
 * remainder after it, and one the office took it off, for Admin and Büro.
 * Before the change the draft showed only „Abzüge“ (werk-flow/werkflow-app#787),
 * captured from this set against that page in werk-flow/werkflow-app#833.
 */
function officeCaptures(role: 'admin' | 'buero'): SetCapture[] {
  const page = { role, route: '/rechnungen/[invoiceId]', view: { kind: 'page' }, ...both } as const;
  return [
    {
      id: `${role}-skonto-erreicht`,
      ...page,
      destination: destination(REACHED_TITLE, false),
      reveal: 'Skonto für Anzahlung',
    },
    // The remainder after the Skonto, the screen the draft showed before as „Abzüge“ alone.
    {
      id: `${role}-skonto-abzuege`,
      ...page,
      destination: destination(REACHED_TITLE, false),
      reveal: 'Abzüge',
    },
    {
      id: `${role}-skonto-entfernt`,
      ...page,
      destination: destination(REMOVED_TITLE, true),
      reveal: 'Skonto für Anzahlung',
    },
  ];
}

acceptanceSet({
  id: 'final-skonto-2026-12-03',
  captures: [...officeCaptures('admin'), ...officeCaptures('buero')],
  standalone: [],
});

import { createHash, randomUUID } from 'node:crypto';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { readOfferWork, seedConvertedOffer } from './offer-conversions';
import { seedLeistung } from './price-catalog';
import { createAdminClient, persisted, type Persisted } from './shared';
import { seedJobAssignment } from './work';
import { createTestUser, goldenTestEmail } from '../seed';
import type { TestUser, TestWorld } from '../world';

// A made-up Nachtrag: an accepted offer converted into a job, and on it a
// Regie- oder Änderungsnachweis the world's employee submits through the real
// revision function, which reports the Nachtrag „gemeldet“ in the same call
// (werk-flow/werkflow-planning#390). The customer agreed on site, by word of
// mouth, to an agreed price the field does not know.

/** Seeds the Nachtrag on a new job titled `<title> <runId>`; answers the job's number. */
export async function seedOrderExtra(world: TestWorld, title: string): Promise<string> {
  const offerId = await seedConvertedOffer(world, title);
  const { data: order } = await createAdminClient()
    .from('orders')
    .select('job_id')
    .eq('organization_id', world.orgId)
    .eq('offer_id', offerId)
    .single()
    .throwOnError();
  if (!order.job_id) throw new Error('The converted offer has no job.');
  await submitChangeNachweis(world, order.job_id, 'Zusätzlicher Heizkörper Bad');
  return convertedJobNumber(world, offerId);
}

/**
 * Submits a Regie- oder Änderungsnachweis titled `title` on the job as the
 * world's employee, with the customer's answer, through the real revision
 * function, then checks that the same call created the Nachtrag.
 */
export async function submitChangeNachweis(world: TestWorld, jobId: string, title: string): Promise<void> {
  const admin = createAdminClient();
  const artifactId = randomUUID();
  await admin
    .rpc(
      'create_work_artifact_revision',
      rpcArgs('create_work_artifact_revision', {
        p_organization_id: world.orgId,
        p_actor_id: world.users.employee.id,
        p_artifact_id: artifactId,
        p_revision_id: artifactId,
        p_expected_version: 0,
        p_job_id: jobId,
        p_project_id: null,
        p_kind: 'change_work',
        p_visibility: 'customer_facing',
        p_captured_at: new Date().toISOString(),
        p_title: title,
        p_content: {
          changeDescription: 'Heizkörper im Bad ergänzen, Anschluss an den Heizkreis 2',
          changeReason: 'Wunsch der Kundin beim Rundgang',
          requestedByContext: 'Erika Musterfrau, Eigentümerin',
          authorizationState: 'authorized',
          authorizedBy: 'Erika Musterfrau',
          authorizationChannel: 'verbal',
          authorizedOn: getBusinessTodayIso(),
          priceBasis: 'agreed_price',
          scheduleImpact: 'Ein Tag mehr im Bad',
        },
        p_corrects_revision_id: null,
        p_correction_reason: null,
        p_submit: true,
        p_submit_action_id: randomUUID(),
      }),
    )
    .throwOnError();
  await admin
    .from('order_extras')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('work_artifact_id', artifactId)
    .single()
    .throwOnError();
}

/** The number of the job the offer became. */
async function convertedJobNumber(world: TestWorld, offerId: string): Promise<string> {
  const work = await readOfferWork(world, offerId);
  if (!work) throw new Error('The converted offer has no work.');
  return work.number;
}

// The Nachtragsangebot of that Nachtrag (werk-flow/werkflow-planning#391): a
// radiator at 487,13 € and two thermostat heads at 23,19 € (19 %), 533,51 €
// net, 101,37 € VAT, 634,88 € gross.
const CHANGE_SECTIONS = [
  {
    title: 'Nachtrag Bad',
    netCents: 53_351,
    positions: [
      ['Heizkörper Ebereschenweg 600 x 1000', '1', 48_713, 48_713],
      ['Thermostatkopf Ebereschenweg', '2', 2319, 4638],
    ].map(([name, quantity, unitPriceCents, amountCents]) => ({
      kind: 'free',
      name,
      description: '',
      quantity,
      unit: 'piece',
      unitLabel: 'Stk',
      unitPriceCents,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      amountCents,
      source: null,
      positionType: { kind: 'normal' },
    })),
  },
];
const CHANGE_TOTALS = { netCents: 53_351, taxCents: 10_137, grossCents: 63_488 };

/** The Nachtragsangebot's priced Position as the office reads it, and every amount of it the field never reads. */
export const EXTRA_OFFER_SHOWN = {
  position: 'Heizkörper Ebereschenweg 600 x 1000',
  positionPrice: '487,13 €',
  /** As the Annahme dialog states the accepted scope. */
  totals: '533,51 € netto, 634,88 € brutto',
  amounts: ['487,13', '23,19', '533,51', '101,37', '634,88'],
} as const;

/** The Nachtragsangebot the office wrote for the job's Nachweis titled `title`, read back by its title. */
export async function readExtraOffer(
  world: TestWorld,
  jobId: string,
  title: string,
): Promise<Persisted<{ offerId: string }>> {
  const { data } = await createAdminClient()
    .from('offers')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('job_id', jobId)
    .eq('title', `Nachtrag: ${title}`)
    .single()
    .throwOnError();
  return persisted({ offerId: data.id });
}

/** Saves the priced lines of a Nachtragsangebot so the office can open it before sending. */
export async function priceExtraOffer(world: TestWorld, offerId: string): Promise<void> {
  await createAdminClient()
    .rpc('save_offer_content', {
      p_actor_id: world.users.buero.id,
      p_organization_id: world.orgId,
      p_offer_id: offerId,
      p_expected_content_version: 1,
      p_attempt_key: randomUUID(),
      p_sections: CHANGE_SECTIONS,
      p_totals: { ...CHANGE_TOTALS, positionTypes: true },
    })
    .throwOnError();
}

/** Sends the priced draft for the office to record the customer's decision. */
export async function sendExtraOffer(world: TestWorld, offerId: string): Promise<void> {
  const documentId = randomUUID();
  await createAdminClient()
    .rpc('send_offer', {
      p_actor_id: world.users.buero.id,
      p_organization_id: world.orgId,
      p_offer_id: offerId,
      p_expected_version: 1,
      p_expected_content_version: 2,
      p_attempt_key: randomUUID(),
      p_channel: 'email',
      p_sent_on: getBusinessTodayIso(),
      p_recipient_name: 'Erika Musterfrau',
      p_recipient_address: 'Ebereschenweg 3, 10115 Berlin',
      p_snapshot: { positionTypes: true },
      p_document_id: documentId,
      p_storage_path: `${world.orgId}/${documentId}/Nachtragsangebot.pdf`,
      p_file_name: `Nachtragsangebot ${offerId}.pdf`,
      p_size_bytes: 2048,
      p_content_hash: createHash('sha256').update(documentId).digest('hex'),
    })
    .throwOnError();
}

/** What the employee reports done on the Regie- oder Änderungsnachweis the office agrees „nach Aufwand“. */
export const EXTRA_TIME_AND_MATERIAL_WORK = 'Zweiten Heizkreis absperren';

// The rates a Nachtrag agreed „nach Aufwand“ freezes (werk-flow/werkflow-planning#755): the
// organization's Leistungen of kind Arbeit and Anfahrt, whose made-up list prices appear nowhere else.
export const EXTRA_RATES = [
  {
    number: 'NA-1',
    name: 'Monteurstunde Eberesche',
    kind: 'arbeit',
    unit: 'hour',
    cents: 7183,
    shown: '71,83 €',
  },
  {
    number: 'NA-2',
    name: 'Anfahrt Eberesche',
    kind: 'anfahrt',
    unit: 'flat_rate',
    cents: 3947,
    shown: '39,47 €',
  },
] as const;

/** Seeds the two Leistungen of EXTRA_RATES, priced from 2026-01-01. */
export async function seedExtraRates(world: TestWorld): Promise<void> {
  for (const rate of EXTRA_RATES) {
    await seedLeistung({
      orgId: world.orgId,
      actorId: world.users.admin.id,
      leistungNumber: `${rate.number}-${world.runId}`,
      name: rate.name,
      kind: rate.kind,
      unit: rate.unit,
      prices: [{ validFrom: '2026-01-01', salePriceCents: rate.cents, costRateCents: null }],
    });
  }
}

export type PersistedOrderExtra = Persisted<{
  title: string;
  leadState: string;
  decision: string;
  priceStatus: string;
  amountCents: number | null;
  frozenRates: number;
}>;

/** The job's Nachträge by their Nachweis's title, with how many revisions froze rates „nach Aufwand“. */
export async function readJobExtras(world: TestWorld, jobId: string): Promise<PersistedOrderExtra[]> {
  const { data } = await createAdminClient()
    .from('order_extras')
    .select(
      'lead_state, decision, price_status, amount_cents, revision:work_artifact_revisions!order_extras_revision_fk(title), order_extra_rate_agreements(id)',
    )
    .eq('organization_id', world.orgId)
    .eq('job_id', jobId)
    .throwOnError();
  return data.map((extra) =>
    persisted({
      title: extra.revision.title,
      leadState: extra.lead_state,
      decision: extra.decision,
      priceStatus: extra.price_status,
      amountCents: extra.amount_cents,
      frozenRates: extra.order_extra_rate_agreements.length,
    }),
  );
}

/**
 * Creates this journey's own member and names them the Projektleitung of the job, assigned
 * to it as well, so the job's page opens to them; answers that person.
 */
export async function seedJobLead(world: TestWorld, jobId: string): Promise<TestUser> {
  const admin = createAdminClient();
  const lead: TestUser = {
    id: randomUUID(),
    email: goldenTestEmail('extra-lead', world.runId),
    password: `GgExtra!${world.runId}#2026`,
    firstName: 'Lena',
    lastName: 'Leitung',
  };
  await createTestUser(admin, lead);
  await admin
    .from('organization_members')
    .insert({ organization_id: world.orgId, user_id: lead.id, role: 'employee' })
    .throwOnError();
  await seedJobAssignment({ orgId: world.orgId, actorId: world.users.admin.id, jobId, userId: lead.id });
  await createAdminClient()
    .rpc(
      'name_work_lead',
      rpcArgs('name_work_lead', {
        p_organization_id: world.orgId,
        p_actor_id: world.users.admin.id,
        p_project_id: null,
        p_job_id: jobId,
        p_lead_user_id: lead.id,
        p_expected_lead_id: null,
      }),
    )
    .throwOnError();
  return lead;
}

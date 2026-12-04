import { createHash, randomUUID } from 'node:crypto';
import { chargingInputsSchema, resolveChargingPricing } from '../../../../lib/orders/charging-basis';
import { toJson } from '../../../../lib/supabase/json';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { getBusinessTodayIso } from '../../../../lib/date-time/berlin';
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
 * function, which reports its Nachtrag; answers the Nachtrag's id.
 */
export async function submitChangeNachweis(world: TestWorld, jobId: string, title: string): Promise<string> {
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
  const { data: extra } = await admin
    .from('order_extras')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('work_artifact_id', artifactId)
    .single()
    .throwOnError();
  return extra.id;
}

/** The number of the job the offer became. */
export async function convertedJobNumber(world: TestWorld, offerId: string): Promise<string> {
  const work = await readOfferWork(world, offerId);
  if (!work) throw new Error('The converted offer has no work.');
  return work.number;
}

// The Nachtragsangebot of that Nachtrag (werk-flow/werkflow-planning#391): a
// radiator at 487,13 € and two thermostat heads at 23,19 € (19 %), 533,51 €
// net, 101,37 € VAT, 634,88 € gross, written through create_extra_offer and
// save_offer_content; `freigegeben` sends it, records its Annahme and releases
// the Nachtrag, so its scope is a released change of the job's order.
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

/** Seeds a Nachtrag with its priced Nachtragsangebot on a new job; answers the job's number and the offer's id. */
export async function seedExtraOffer(
  world: TestWorld,
  title: string,
  stage: 'entwurf' | 'freigegeben',
): Promise<{ jobNumber: string; offerId: string }> {
  const jobNumber = await seedOrderExtra(world, title);
  const admin = createAdminClient();
  const office = { p_actor_id: world.users.buero.id, p_organization_id: world.orgId };
  const { data: job } = await admin
    .from('jobs')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('job_number', jobNumber)
    .single()
    .throwOnError();
  const extraOf = async () =>
    (
      await admin
        .from('order_extras')
        .select('id, version')
        .eq('organization_id', world.orgId)
        .eq('job_id', job.id)
        .single()
        .throwOnError()
    ).data;
  const extra = await extraOf();
  const { data: offerId } = await admin
    .rpc(
      'create_extra_offer',
      rpcArgs('create_extra_offer', {
        ...office,
        p_extra_id: extra.id,
        p_expected_version: extra.version,
        p_attempt_key: randomUUID(),
      }),
    )
    .throwOnError();
  if (!offerId) throw new Error('The Nachtragsangebot fixture returned no offer.');
  await priceExtraOffer(world, offerId, stage === 'entwurf' ? 'entwurf' : 'angenommen');
  if (stage === 'entwurf') return { jobNumber, offerId };
  const agreed = await extraOf();
  await admin
    .rpc(
      'decide_order_extra',
      rpcArgs('decide_order_extra', {
        p_organization_id: world.orgId,
        p_actor_id: world.users.buero.id,
        p_extra_id: agreed.id,
        p_expected_version: agreed.version,
        p_attempt_key: randomUUID(),
        p_step: 'released',
        p_reason: null,
        p_amount_cents: null,
      }),
    )
    .throwOnError();
  return { jobNumber, offerId };
}

/**
 * Prices the Nachtragsangebot `offerId` as the office does in its editor:
 * the scope above saved; for `gesendet` also sent, for `angenommen` also
 * accepted, so its Nachtrag is agreed at 533,51 € net and its scope is a
 * change of the order.
 */
export async function priceExtraOffer(
  world: TestWorld,
  offerId: string,
  stage: 'entwurf' | 'gesendet' | 'angenommen',
): Promise<void> {
  const admin = createAdminClient();
  const office = { p_actor_id: world.users.buero.id, p_organization_id: world.orgId };
  await admin
    .rpc('save_offer_content', {
      ...office,
      p_offer_id: offerId,
      p_expected_content_version: 1,
      p_attempt_key: randomUUID(),
      p_sections: CHANGE_SECTIONS,
      p_totals: { ...CHANGE_TOTALS, positionTypes: true },
    })
    .throwOnError();
  if (stage === 'entwurf') return;
  const documentId = randomUUID();
  const today = getBusinessTodayIso();
  await admin
    .rpc('send_offer', {
      ...office,
      p_offer_id: offerId,
      p_expected_version: 1,
      p_expected_content_version: 2,
      p_attempt_key: randomUUID(),
      p_channel: 'email',
      p_sent_on: today,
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
  if (stage === 'gesendet') return;
  await admin
    .rpc('accept_offer', {
      ...office,
      p_offer_id: offerId,
      p_expected_version: 2,
      p_attempt_key: randomUUID(),
      p_revision: 1,
      p_accepted_by_name: 'Erika Musterfrau',
      p_accepted_on: today,
      p_channel: 'email',
      p_note: '',
      p_chosen_options: [],
      p_totals: CHANGE_TOTALS,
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

/**
 * Agrees the Nachtrag `extraId` „nach Aufwand“ and releases it, as Büro: the
 * rates of today, resolved by the server's rule from the database's inputs.
 */
async function agreeAndReleaseTimeAndMaterial(world: TestWorld, extraId: string): Promise<void> {
  const admin = createAdminClient();
  const versionOf = async () =>
    (
      await admin
        .from('order_extras')
        .select('version')
        .eq('organization_id', world.orgId)
        .eq('id', extraId)
        .single()
        .throwOnError()
    ).data.version;
  const { data: inputs } = await admin
    .rpc('get_order_extra_rate_inputs', { p_organization_id: world.orgId, p_extra_id: extraId })
    .throwOnError();
  await admin
    .rpc('agree_order_extra_time_and_material', {
      p_organization_id: world.orgId,
      p_actor_id: world.users.buero.id,
      p_extra_id: extraId,
      p_expected_version: await versionOf(),
      p_attempt_key: randomUUID(),
      p_pricing: toJson(resolveChargingPricing(chargingInputsSchema.parse(inputs))),
    })
    .throwOnError();
  await admin
    .rpc(
      'decide_order_extra',
      rpcArgs('decide_order_extra', {
        p_organization_id: world.orgId,
        p_actor_id: world.users.buero.id,
        p_extra_id: extraId,
        p_expected_version: await versionOf(),
        p_attempt_key: randomUUID(),
        p_step: 'released',
        p_reason: null,
        p_amount_cents: null,
      }),
    )
    .throwOnError();
}

/** Seeds a job titled `<title> <runId>` whose Nachtrag is agreed „nach Aufwand“ and released; answers its number. */
export async function seedTimeAndMaterialExtra(world: TestWorld, title: string): Promise<string> {
  await seedExtraRates(world);
  const offerId = await seedConvertedOffer(world, title);
  const work = await readOfferWork(world, offerId);
  if (!work) throw new Error('The converted offer has no work.');
  await agreeAndReleaseTimeAndMaterial(
    world,
    await submitChangeNachweis(world, work.workId, 'Absperrung Heizkreis 2'),
  );
  return work.number;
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

import { createHash, randomUUID } from 'node:crypto';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { getBusinessTodayIso } from '../../../../lib/date-time/berlin';
import { readOfferWork, seedConvertedOffer } from './offer-conversions';
import { createAdminClient } from './shared';
import type { TestWorld } from '../world';

// A made-up Nachtrag: an accepted offer converted into a job, and on it a
// Regie- oder Änderungsnachweis the world's employee submits through the real
// revision function, which reports the Nachtrag „gemeldet“ in the same call
// (werk-flow/werkflow-planning#390). The customer agreed on site, by word of
// mouth, to an agreed price the field does not know.

/** Seeds the Nachtrag on a new job titled `<title> <runId>`; answers the job's number. */
export async function seedOrderExtra(world: TestWorld, title: string): Promise<string> {
  const offerId = await seedConvertedOffer(world, title);
  const admin = createAdminClient();
  const { data: order } = await admin
    .from('orders')
    .select('job_id')
    .eq('organization_id', world.orgId)
    .eq('offer_id', offerId)
    .single()
    .throwOnError();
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
        p_job_id: order.job_id,
        p_project_id: null,
        p_kind: 'change_work',
        p_visibility: 'customer_facing',
        p_captured_at: new Date().toISOString(),
        p_title: 'Zusätzlicher Heizkörper Bad',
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
  return convertedJobNumber(world, offerId);
}

/** The number of the job the offer became. */
export async function convertedJobNumber(world: TestWorld, offerId: string): Promise<string> {
  const work = await readOfferWork(world, offerId);
  if (!work) throw new Error('The converted offer has no work.');
  return work.number;
}

// The Nachtragsangebot of that Nachtrag (werk-flow/werkflow-planning#391): a
// radiator at 487,13 € and two thermostat heads at 23,19 € (19 %), 533,51 €
// net, 101,37 € VAT, 635,88 € gross, written through create_extra_offer and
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
  if (stage === 'entwurf') return { jobNumber, offerId };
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

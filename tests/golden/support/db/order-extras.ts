import { randomUUID } from 'node:crypto';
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

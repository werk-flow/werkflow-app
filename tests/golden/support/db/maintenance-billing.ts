import { randomUUID } from 'node:crypto';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { seedCompletedMaintenanceVisit } from './maintenance-visits';
import { createAdminClient } from './shared';

/** A completed visit with the requested billing state, independent of capture order and width. */
export async function seedMaintenanceBillingVisit(
  input: Parameters<typeof seedCompletedMaintenanceVisit>[0] & { settled: boolean },
): Promise<{ planNumber: string; jobId: string }> {
  const visit = await seedCompletedMaintenanceVisit(input);
  const admin = createAdminClient();
  const { data: due } = await admin
    .from('maintenance_due_work')
    .select('job_id')
    .eq('organization_id', input.orgId)
    .eq('id', visit.dueWorkId)
    .single()
    .throwOnError();
  if (!due?.job_id) throw new Error('The completed billing visit has no job.');
  if (input.settled)
    await admin
      .rpc(
        'record_maintenance_billing_decision',
        rpcArgs('record_maintenance_billing_decision', {
          p_organization_id: input.orgId,
          p_actor_id: input.actorId,
          p_job_id: due.job_id,
          p_idempotency_key: randomUUID(),
          p_kind: 'nicht_abzurechnen',
          p_reason: 'Im Vertrag enthalten',
        }),
      )
      .throwOnError();
  return { planNumber: visit.planNumber, jobId: due.job_id };
}

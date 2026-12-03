import { spawn } from 'node:child_process';
import { requireEnv } from '../env';
import { uuidSchema } from '../../../../lib/validation/uuid';
import { createAdminClient, persisted, type Persisted } from './shared';

export type PersistedMaintenanceContract = Persisted<{ id: string; coverageNumber: string }>;

/** A surface fixture returns the contract the database kept, not its seed input. */
export async function readMaintenanceContract(
  organizationId: string,
  coverageNumber: string,
): Promise<PersistedMaintenanceContract> {
  const { data } = await createAdminClient()
    .from('maintenance_coverages')
    .select('id,coverage_number')
    .eq('organization_id', organizationId)
    .eq('coverage_number', coverageNumber)
    .single()
    .throwOnError();
  return persisted({ id: data.id, coverageNumber: data.coverage_number });
}

/** A valid revision to restore after a synthetic missing-revision read failure. */
export async function readContractPlanRevision(
  organizationId: string,
  coverageId: string,
): Promise<Persisted<{ id: string; revisionId: string }>> {
  const { data } = await createAdminClient()
    .from('maintenance_plans')
    .select('id,current_revision_id')
    .eq('organization_id', organizationId)
    .eq('maintenance_coverage_id', coverageId)
    .order('id')
    .limit(1)
    .single()
    .throwOnError();
  if (!data.current_revision_id) throw new Error('The fixture plan must start with a current revision.');
  return persisted({ id: data.id, revisionId: data.current_revision_id });
}

/** Local-only fixture fault, in the same transaction-local write scope as the maintenance RPCs. */
export async function setContractPlanRevision(
  organizationId: string,
  planId: string,
  revisionId: string | null,
): Promise<void> {
  const host = new URL(requireEnv('NEXT_PUBLIC_SUPABASE_URL')).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost')
    throw new Error('Revision fault fixtures require the local stack.');
  const child = spawn(
    'docker',
    [
      'exec',
      '-i',
      'supabase_db_werkflow-app',
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-v',
      `organization_id=${uuidSchema.parse(organizationId)}`,
      '-v',
      `plan_id=${uuidSchema.parse(planId)}`,
      '-v',
      `revision_id=${revisionId === null ? '' : uuidSchema.parse(revisionId)}`,
    ],
    { stdio: ['pipe', 'ignore', 'ignore'] },
  );
  await new Promise<void>((resolve, reject) => {
    child.once('error', () => reject(new Error('The local fixture SQL process failed.')));
    child.once('close', (code) =>
      code === 0 ? resolve() : reject(new Error('The local fixture revision change failed.')),
    );
    child.stdin.end(`begin;
      set local app.maintenance_write = 'true';
      update public.maintenance_plans set current_revision_id = nullif(:'revision_id', '')::uuid
        where organization_id = :'organization_id'::uuid and id = :'plan_id'::uuid;
      commit;`);
  });
}

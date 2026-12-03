import { createAdminClient, persisted, type Persisted } from './shared';

export type PersistedMaintenanceContract = Persisted<{ coverageNumber: string }>;

/** A surface fixture returns the contract the database kept, not its seed input. */
export async function readMaintenanceContract(
  organizationId: string,
  coverageNumber: string,
): Promise<PersistedMaintenanceContract> {
  const { data } = await createAdminClient()
    .from('maintenance_coverages')
    .select('coverage_number')
    .eq('organization_id', organizationId)
    .eq('coverage_number', coverageNumber)
    .single()
    .throwOnError();
  return persisted({ coverageNumber: data.coverage_number });
}

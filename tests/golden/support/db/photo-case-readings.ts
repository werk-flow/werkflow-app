import type { TestWorld } from '../world';
import { createAdminClient } from './shared';

/** Invented values for the type plate and display of a sent heating case. */
export async function seedPhotoReadings(world: TestWorld, caseId: string): Promise<void> {
  const admin = createAdminClient();
  for (const { slot, ...values } of [
    { slot: 'typenschild', manufacturer: 'Musterwärme', model: 'MW 320 Plus', built_year: 2019 },
    { slot: 'anzeige', error_code: 'F.28' },
  ]) {
    await admin
      .from('photo_case_files')
      .update(values)
      .eq('organization_id', world.orgId)
      .eq('case_id', caseId)
      .is('round_id', null)
      .eq('slot', slot)
      .eq('readability', 'lesbar')
      .select('id')
      .single()
      .throwOnError();
  }
}

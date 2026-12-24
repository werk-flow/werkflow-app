// Isolated stand-in for the actions of Einstellungen → Organisation: a save waits in the write gate until the
// spec answers it.
import type { OrganizationSettingsValues } from '@/lib/org/schemas';
import { holdWrite, unexpectedWrite } from './held-write-boundary';

export async function updateOrganizationSettings(input: OrganizationSettingsValues) {
  const refusal = await holdWrite('organization-settings', input);
  return refusal ? { success: false as const, error: refusal } : { success: true as const, ...input };
}

export const deleteOrganization = unexpectedWrite;

// Isolated stand-in for the actions of Einstellungen → Organisation: a save, and a deletion that the spec
// refuses, wait in the write gate until the spec answers them.
import type { DeleteOrgResult } from '@/lib/org/delete-action';
import type { OrganizationSettingsValues } from '@/lib/org/schemas';
import { holdWrite, unexpectedWrite } from './held-write-boundary';

declare global {
  interface Window {
    /** The next refused deletion says that Stripe had already ended the subscription. */
    organizationSubscriptionEnded?: boolean;
  }
}

export async function updateOrganizationSettings(input: OrganizationSettingsValues) {
  const refusal = await holdWrite('organization-settings', input);
  return refusal ? { success: false as const, error: refusal } : { success: true as const, ...input };
}

export async function deleteOrganization(confirmationName: string): Promise<DeleteOrgResult> {
  const error = await holdWrite('organization-deletion', confirmationName);
  if (!error) return unexpectedWrite();
  return window.organizationSubscriptionEnded
    ? { success: false, error, subscriptionEnded: true }
    : { success: false, error };
}

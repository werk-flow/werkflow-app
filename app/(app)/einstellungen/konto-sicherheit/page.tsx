import { unstable_rethrow } from 'next/navigation';

import { AccountSecuritySettings } from '@/components/settings/account-security-settings';
import { readAccountDeletionState } from '@/lib/account-deletion/own-state';
import { logError } from '@/lib/logging';
import { resolvePageMembership } from '@/lib/org/page-context';
import { getInitialEmailChangeWizardState } from '@/lib/settings/email-change-state';
import type { EmailChangeWizardState } from '@/lib/settings/email-change.types';

/** Null: the state could not be read. The card shows the failure with a retry instead of an idle wizard that hides a change in progress. */
async function readEmailChangeState(): Promise<EmailChangeWizardState | null> {
  try {
    return await getInitialEmailChangeWizardState({ failOnReadError: true });
  } catch (error) {
    unstable_rethrow(error);
    logError('settings.email_change_state.read_failed', error);
    return null;
  }
}

/** What „Konto löschen“ shows for the active organization; null without one. */
async function readAccountDeletion() {
  const { user, membership } = await resolvePageMembership();
  if (!membership) return null;
  return {
    organizationId: membership.orgId,
    organizationName: membership.name,
    state: await readAccountDeletionState(user.id, membership),
  };
}

export default async function AccountSecuritySettingsPage() {
  const [initialEmailChangeState, accountDeletion] = await Promise.all([
    readEmailChangeState(),
    readAccountDeletion(),
  ]);
  return (
    <AccountSecuritySettings
      initialEmailChangeState={initialEmailChangeState}
      accountDeletion={accountDeletion}
    />
  );
}

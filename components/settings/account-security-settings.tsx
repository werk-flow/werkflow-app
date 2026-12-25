'use client';

import { RegionLoadError } from '@/components/shared/region-load-error';
import { AccountDeletionCard } from '@/components/settings/account-deletion-card';
import { EmailChangeCard } from '@/components/settings/email-change-card';
import { PasswordChangeCard } from '@/components/settings/password-change-card';
import type { AccountDeletionState } from '@/lib/account-deletion/own-state';
import { type EmailChangeWizardState } from '@/lib/settings/email-change.types';

type AccountSecuritySettingsProps = {
  /** Null when the e-mail change state could not be read. */
  initialEmailChangeState: EmailChangeWizardState | null;
  /** The active organization and the caller's deletion state in it; null without one. */
  accountDeletion: {
    organizationId: string;
    organizationName: string;
    state: AccountDeletionState | 'load_failed';
  } | null;
};

export function AccountSecuritySettings({
  initialEmailChangeState,
  accountDeletion,
}: AccountSecuritySettingsProps) {
  return (
    <div className="space-y-6">
      {initialEmailChangeState ? (
        <EmailChangeCard initialState={initialEmailChangeState} />
      ) : (
        <RegionLoadError title="Der Stand deiner E-Mail-Änderung konnte nicht geladen werden" />
      )}
      <PasswordChangeCard />
      {accountDeletion ? <AccountDeletionCard {...accountDeletion} /> : null}
    </div>
  );
}

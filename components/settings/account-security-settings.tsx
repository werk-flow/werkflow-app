'use client';

import { useState } from 'react';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import type { FormGroupProps } from '@/components/shared/form-body';
import { EMAIL_GROUP, PASSWORD_GROUP } from '@/components/settings/account-security-parts';
import { DELETION_GROUP } from '@/components/settings/account-deletion-parts';
import { useSettingsHeader } from '@/components/settings/use-settings-header';
import { useGroupRead } from '@/components/settings/use-group-read';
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
  const header = useSettingsHeader('konto-sicherheit');
  const { shown, stale } = useGroupRead(initialEmailChangeState);
  const [emailActive, setEmailActive] = useState(false);
  const groups: FormGroupProps[] = [
    {
      ...EMAIL_GROUP,
      stale,
      state: shown
        ? { kind: 'read', content: <EmailChangeCard initialState={shown} onActiveChange={setEmailActive} /> }
        : { kind: 'failed', message: 'Der Stand deiner E-Mail-Änderung konnte nicht geladen werden' },
    },
    { ...PASSWORD_GROUP, state: { kind: 'read', content: <PasswordChangeCard primary={!emailActive} /> } },
  ];
  if (accountDeletion) {
    const { organizationId, organizationName, state } = accountDeletion;
    groups.push({
      ...DELETION_GROUP,
      state: {
        kind: 'read',
        content: (
          <AccountDeletionCard
            key={organizationId}
            organizationId={organizationId}
            organizationName={organizationName}
            state={state}
          />
        ),
      },
    });
  }
  return <FormGroupsLayout header={header} groups={groups} />;
}

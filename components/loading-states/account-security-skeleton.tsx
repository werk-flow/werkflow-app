'use client';

import { useUserProfile } from '@/components/user/user-profile-context';
import { canAdminister } from '@/lib/org/can-administer';
import { useOrganization } from '@/components/organization/organization-context';
import {
  ACCOUNT_DELETION_BUTTONS,
  ADMIN_DELETES_ORGANIZATION_FIRST,
  AccountDeletionFacts,
  DELETION_GROUP,
  AdminAccountDeletionNote,
} from '@/components/settings/account-deletion-parts';
import {
  EMAIL_GROUP,
  EMAIL_START,
  EmailSummary,
  PASSWORD_GROUP,
  PASSWORD_START,
  PasswordSummary,
} from '@/components/settings/account-security-parts';
import { useSettingsHeader } from '@/components/settings/use-settings-header';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import { FormStepActions, FormStepPlaceholder } from '@/components/shared/form-steps';

export function AccountSecuritySkeleton() {
  const header = useSettingsHeader('konto-sicherheit');
  const { activeOrg } = useOrganization();
  const { profile } = useUserProfile();
  const canEdit = activeOrg !== null && canAdminister(activeOrg.role);
  const organizationName = activeOrg?.name ?? 'der aktiven Organisation';
  const address = (
    <EmailSummary email={profile?.email} action={<FormStepPlaceholder>{EMAIL_START}</FormStepPlaceholder>} />
  );
  const password = <PasswordSummary action={<FormStepPlaceholder>{PASSWORD_START}</FormStepPlaceholder>} />;
  const deletion = (
    <>
      {canEdit ? (
        <>
          <AdminAccountDeletionNote organizationName={organizationName} />
          <p className="text-sm text-muted-foreground">{ADMIN_DELETES_ORGANIZATION_FIRST}</p>
        </>
      ) : (
        <AccountDeletionFacts organizationName={organizationName} />
      )}
      <FormStepActions>
        <FormStepPlaceholder>
          {canEdit ? ACCOUNT_DELETION_BUTTONS.organization : ACCOUNT_DELETION_BUTTONS.request}
        </FormStepPlaceholder>
      </FormStepActions>
    </>
  );
  return (
    <FormGroupsLayout
      header={header}
      groups={[
        { ...EMAIL_GROUP, state: { kind: 'loading', sections: [{ fields: address }] } },
        { ...PASSWORD_GROUP, state: { kind: 'loading', sections: [{ fields: password }] } },
        { ...DELETION_GROUP, state: { kind: 'loading', sections: [{ fields: deletion }] } },
      ]}
    />
  );
}

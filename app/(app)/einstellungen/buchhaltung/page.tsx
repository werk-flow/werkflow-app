import { AccountingSettings } from '@/components/settings/accounting-settings';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';
import { readAccounting } from '@/lib/settings/accounting-read';

export default async function AccountingSettingsPage() {
  const {
    userId,
    membership: { orgId },
  } = await readSettingsSectionMembership('buchhaltung');
  return (
    <AccountingSettings key={orgId} organizationId={orgId} mapping={await readAccounting(userId, orgId)} />
  );
}

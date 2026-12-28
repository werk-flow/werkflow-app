import { InvoiceSettingsPage } from '@/components/settings/invoice-settings';
import { readInvoiceSettings } from '@/lib/invoices/settings-reads';
import { logError } from '@/lib/logging';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';
import { canAdminister } from '@/lib/org/can-administer';

// Admin and Büro open this section, Admin saves it; an employee goes to their
// profile (lib/settings/sections.ts). The actions check the role again.
export default async function RechnungenSettingsPage() {
  const { membership } = await readSettingsSectionMembership('rechnungen');
  const read = await readInvoiceSettings(membership.orgId).catch((error: unknown) => {
    logError('settings.rechnungen.read_failed', error);
    return null;
  });
  return (
    <InvoiceSettingsPage
      organizationId={membership.orgId}
      read={read}
      canEdit={canAdminister(membership.role)}
    />
  );
}

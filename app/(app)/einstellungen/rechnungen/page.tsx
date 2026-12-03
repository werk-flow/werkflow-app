import { InvoiceReleaseSetting } from '@/components/settings/invoice-release-setting';
import { InvoiceSettingsForm } from '@/components/settings/invoice-settings-form';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { readInvoiceRelease } from '@/lib/invoices/release-reads';
import { readInvoiceSettings } from '@/lib/invoices/settings-reads';
import { logError } from '@/lib/logging';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';

// Admin and Büro open this section, Admin saves it; an employee goes to their
// profile (lib/settings/sections.ts). The action checks the role again.
export default async function RechnungenSettingsPage() {
  const { membership } = await readSettingsSectionMembership('rechnungen');
  const [settings, release] = await Promise.all([
    readInvoiceSettings(membership.orgId),
    readInvoiceRelease(membership.orgId, null),
  ]).catch((error: unknown) => {
    logError('settings.rechnungen.read_failed', error);
    return [null, null] as const;
  });
  if (!settings || !release) {
    return (
      <RegionLoadError title="Rechnungseinstellungen nicht geladen">
        Die Rechnungseinstellungen sind gerade nicht erreichbar. Versuche es in einem Moment erneut.
      </RegionLoadError>
    );
  }
  return (
    <div className="space-y-6">
      <InvoiceSettingsForm
        organizationId={membership.orgId}
        settings={settings}
        canEdit={membership.role === 'admin'}
      />
      <InvoiceReleaseSetting
        organizationId={membership.orgId}
        required={release.required}
        waitingCount={release.waitingCount}
        canEdit={membership.role === 'admin'}
      />
    </div>
  );
}

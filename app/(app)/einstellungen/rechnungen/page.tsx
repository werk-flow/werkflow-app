import { InvoiceNumberSeriesSettings } from '@/components/settings/invoice-number-series';
import { InvoiceReleaseSetting } from '@/components/settings/invoice-release-setting';
import { InvoiceSettingsForm } from '@/components/settings/invoice-settings-form';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { readInvoiceNumbering, readInvoiceSettings } from '@/lib/invoices/settings-reads';
import { logError } from '@/lib/logging';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';

// Admin and Büro open this section, Admin saves it; an employee goes to their
// profile (lib/settings/sections.ts). The actions check the role again.
export default async function RechnungenSettingsPage() {
  const { membership } = await readSettingsSectionMembership('rechnungen');
  const read = await Promise.all([
    readInvoiceSettings(membership.orgId),
    readInvoiceNumbering(membership.orgId),
  ]).catch((error: unknown) => {
    logError('settings.rechnungen.read_failed', error);
    return null;
  });
  if (!read) {
    return (
      <RegionLoadError title="Rechnungseinstellungen nicht geladen">
        Die Rechnungseinstellungen sind gerade nicht erreichbar. Versuche es in einem Moment erneut.
      </RegionLoadError>
    );
  }
  const [settings, numbering] = read;
  const canEdit = membership.role === 'admin';
  return (
    <div className="space-y-6">
      <InvoiceNumberSeriesSettings
        organizationId={membership.orgId}
        numbering={numbering}
        canEdit={canEdit}
      />
      <InvoiceSettingsForm organizationId={membership.orgId} settings={settings} canEdit={canEdit} />
      <InvoiceReleaseSetting
        organizationId={membership.orgId}
        required={settings.releaseRequired}
        canEdit={canEdit}
      />
    </div>
  );
}

'use client';

import { AreaPicker } from '@/components/settings/area-picker';
import { useKindSeriesGroup } from '@/components/settings/invoice-kind-series';
import { numberSeriesGroup } from '@/components/settings/invoice-number-series';
import { releaseGroup } from '@/components/settings/invoice-release-setting';
import { usePaymentTermsGroup } from '@/components/settings/invoice-settings-form';
import { SERIES_GROUP, TERMS_GROUP } from '@/components/settings/invoice-settings-parts';
import { useGroupRead } from '@/components/settings/use-group-read';
import { useSettingsHeader } from '@/components/settings/use-settings-header';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import type { InvoiceNumbering, InvoiceSettings } from '@/lib/invoices/settings';

type InvoiceRead = InvoiceSettings & { numbering: InvoiceNumbering };
type InvoiceSettingsPageProps = {
  organizationId: string;
  /** Null when its read failed. */
  read: InvoiceRead | null;
  canEdit: boolean;
};

/**
 * Einstellungen → Rechnungen: Admin edits the number series, the series of each kind, the terms and the
 * release; Büro reads them. Another organization starts the page anew.
 */
export function InvoiceSettingsPage({ organizationId, read, canEdit }: InvoiceSettingsPageProps) {
  return (
    <OrganizationInvoiceSettings
      key={organizationId}
      organizationId={organizationId}
      read={read}
      canEdit={canEdit}
    />
  );
}

function OrganizationInvoiceSettings({ organizationId, read, canEdit }: InvoiceSettingsPageProps) {
  const { shown, stale } = useGroupRead(read);
  return shown ? (
    <InvoiceSettingsGroups organizationId={organizationId} read={shown} stale={stale} canEdit={canEdit} />
  ) : (
    <FailedInvoiceSettings />
  );
}

function InvoiceSettingsGroups({
  organizationId,
  read,
  stale,
  canEdit,
}: {
  organizationId: string;
  read: InvoiceRead;
  stale: ReturnType<typeof useGroupRead>['stale'];
  canEdit: boolean;
}) {
  const header = useSettingsHeader('rechnungen', AreaPicker);
  const { numbering, releaseRequired } = read;
  const kinds = useKindSeriesGroup({ organizationId, numbering, canEdit });
  const terms = usePaymentTermsGroup({ organizationId, settings: read, canEdit });
  return (
    <FormGroupsLayout
      header={header}
      primary={TERMS_GROUP.id}
      stale={stale}
      groups={[
        numberSeriesGroup({ organizationId, numbering, canEdit }),
        kinds,
        terms,
        releaseGroup({ organizationId, required: releaseRequired, canEdit }),
      ]}
    />
  );
}

/** One read brings the whole page, so one region says that it failed. */
function FailedInvoiceSettings() {
  const header = useSettingsHeader('rechnungen', AreaPicker);
  return (
    <FormGroupsLayout
      header={header}
      groups={[
        {
          id: SERIES_GROUP.id,
          title: SERIES_GROUP.title,
          state: { kind: 'failed', message: 'Rechnungseinstellungen nicht geladen' },
        },
      ]}
    />
  );
}

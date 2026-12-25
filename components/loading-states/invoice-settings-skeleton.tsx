'use client';

import type { ReactElement } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import {
  InvoiceReleaseFrame,
  KINDS_GROUP,
  KINDS_READ_GROUP,
  KINDS_PLACEHOLDER,
  KINDS_SUBMIT,
  NumberSeriesPlaceholder,
  PaymentTermsFrame,
  RELEASE_GROUP,
  RELEASE_READ_GROUP,
  SERIES_GROUP,
  SERIES_READ_GROUP,
  TERMS_GROUP,
  TERMS_READ_GROUP,
  TERMS_SUBMIT,
} from '@/components/settings/invoice-settings-parts';
import { SETTINGS_CHECKBOX_PLACEHOLDER } from '@/components/settings/settings-checkbox-row';
import { SettingsFieldPlaceholder } from '@/components/settings/settings-field-placeholder';
import { useSettingsHeader, type SettingsPicker } from '@/components/settings/use-settings-header';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import { canAdminister } from '@/lib/org/can-administer';

const TERMS_PLACEHOLDER = <PaymentTermsFrame field={(_, text) => <SettingsFieldPlaceholder text={text} />} />;
const RELEASE_PLACEHOLDER = <InvoiceReleaseFrame required={null} checkbox={SETTINGS_CHECKBOX_PLACEHOLDER} />;

/** Einstellungen → Rechnungen while it loads; Büro's has no buttons. The route's loading file passes the `picker`. */
export function InvoiceSettingsSkeleton({ picker }: { picker?: SettingsPicker }): ReactElement {
  const { activeOrg } = useOrganization();
  const header = useSettingsHeader('rechnungen', picker);
  const canEdit = activeOrg !== null && canAdminister(activeOrg.role);
  const series = <NumberSeriesPlaceholder canEdit={canEdit} />;
  return (
    <FormGroupsLayout
      header={header}
      primary={TERMS_GROUP.id}
      groups={[
        {
          ...(canEdit ? SERIES_GROUP : SERIES_READ_GROUP),
          state: { kind: 'loading', sections: [{ fields: series }] },
        },
        {
          ...(canEdit ? KINDS_GROUP : KINDS_READ_GROUP),
          state: {
            kind: 'loading',
            sections: [{ fields: KINDS_PLACEHOLDER }],
            ...(canEdit && { submit: KINDS_SUBMIT }),
          },
        },
        {
          ...(canEdit ? TERMS_GROUP : TERMS_READ_GROUP),
          state: {
            kind: 'loading',
            sections: [{ fields: TERMS_PLACEHOLDER }],
            ...(canEdit && { submit: TERMS_SUBMIT }),
          },
        },
        {
          ...(canEdit ? RELEASE_GROUP : RELEASE_READ_GROUP),
          state: { kind: 'loading', sections: [{ fields: RELEASE_PLACEHOLDER }] },
        },
      ]}
    />
  );
}

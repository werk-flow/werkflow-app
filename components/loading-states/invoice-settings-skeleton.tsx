import type { ReactElement } from 'react';

import {
  GroupCard,
  InvoiceReleaseFrame,
  KINDS_GROUP,
  KINDS_READ_GROUP,
  KINDS_PLACEHOLDER,
  KINDS_SUBMIT,
  NumberSeriesPlaceholder,
  PaymentTermsBody,
  PaymentTermsHeading,
  SERIES_GROUP,
  SERIES_READ_GROUP,
} from '@/components/settings/invoice-settings-parts';
import { SETTINGS_FIELDS } from '@/components/settings/settings-card-texts';
import { FormGroupBody } from '@/components/shared/form-body';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Card } from '@/components/ui/card';
import { SettingsCheckboxSkeleton, SettingsFieldSkeleton } from './settings-card-skeleton';

const SAVE = <ButtonSkeleton className="sm:ml-auto">Speichern</ButtonSkeleton>;

/** Einstellungen → Rechnungen while it loads; Büro reads the same cards without their controls. */
export function InvoiceSettingsSkeleton({ canEdit }: { canEdit: boolean }): ReactElement {
  return (
    <>
      <GroupCard>
        <FormGroupBody
          {...(canEdit ? SERIES_GROUP : SERIES_READ_GROUP)}
          state={{ kind: 'loading', sections: [{ fields: <NumberSeriesPlaceholder canEdit={canEdit} /> }] }}
          primary={false}
        />
      </GroupCard>
      <GroupCard>
        <FormGroupBody
          {...(canEdit ? KINDS_GROUP : KINDS_READ_GROUP)}
          state={{
            kind: 'loading',
            sections: [{ fields: KINDS_PLACEHOLDER }],
            ...(canEdit && { submit: KINDS_SUBMIT }),
          }}
          primary={false}
        />
      </GroupCard>
      <Card>
        <PaymentTermsHeading canEdit={canEdit} />
        <div>
          <PaymentTermsBody
            fields={
              <>
                <SettingsFieldSkeleton {...SETTINGS_FIELDS.paymentDueDays} />
                <SettingsFieldSkeleton {...SETTINGS_FIELDS.discountPercent} />
                <SettingsFieldSkeleton {...SETTINGS_FIELDS.discountDays} />
              </>
            }
            save={canEdit && SAVE}
          />
        </div>
      </Card>
      <InvoiceReleaseFrame canEdit={canEdit} required={false} checkbox={<SettingsCheckboxSkeleton />} />
    </>
  );
}

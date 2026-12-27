import type { ReactElement } from 'react';

import {
  InvoiceReleaseFrame,
  KindSeriesBody,
  NumberSeriesFrame,
  NumberSeriesRow,
  PaymentTermsBody,
  PaymentTermsHeading,
} from '@/components/settings/invoice-settings-parts';
import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { SETTINGS_CARDS, SETTINGS_FIELDS } from '@/components/settings/settings-card-texts';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Card } from '@/components/ui/card';
import { FormDisclosureSkeleton } from '@/components/ui/form-disclosure';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { INVOICE_KIND_LABELS, INVOICE_KINDS } from '@/lib/invoices/types';
import { SettingsCheckboxSkeleton, SettingsFieldSkeleton } from './settings-card-skeleton';

// A module of its own: the kind card's lazy part shows its skeleton without
// importing every section's (components/settings/invoice-number-series.tsx).

const SAVE = <ButtonSkeleton className="sm:ml-auto">Speichern</ButtonSkeleton>;

/** Which series each invoice kind takes its number from. */
export function KindSeriesCardSkeleton({ canEdit }: { canEdit: boolean }): ReactElement {
  return (
    <Card>
      <SettingsCardHeading {...SETTINGS_CARDS.kindSeries} />
      <div>
        <KindSeriesBody
          fields={INVOICE_KINDS.map((kind) => (
            <SettingsFieldSkeleton key={kind} label={INVOICE_KIND_LABELS[kind]} />
          ))}
          save={canEdit && SAVE}
        />
      </div>
    </Card>
  );
}

/** One series that serves every kind, as a new organization has it. */
function NumberSeriesSkeleton({ canEdit }: { canEdit: boolean }): ReactElement {
  return (
    <NumberSeriesFrame
      canEdit={canEdit}
      rows={
        <NumberSeriesRow
          name={<Skeleton className="h-6 w-24" />}
          nextNumber={
            <>
              Nächste Nummer{' '}
              <span {...skeletonProps('font-medium')}>
                <span className="invisible">RE-2026-001</span>
              </span>
            </>
          }
          kinds={INVOICE_KINDS}
        >
          {canEdit && <FormDisclosureSkeleton className="w-24" />}
        </NumberSeriesRow>
      }
      add={<FormDisclosureSkeleton className="w-48" />}
    />
  );
}

/** Einstellungen → Rechnungen while it loads; Büro reads the same cards without their controls. */
export function InvoiceSettingsSkeleton({ canEdit }: { canEdit: boolean }): ReactElement {
  return (
    <>
      <NumberSeriesSkeleton canEdit={canEdit} />
      <KindSeriesCardSkeleton canEdit={canEdit} />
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

import type { ReactNode } from 'react';

import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import { listRowClassName } from '@/components/ui/list-row';
import { INVOICE_KIND_LABELS, type InvoiceKind } from '@/lib/invoices/types';

// The layout of Einstellungen → Rechnungen, shared by the page and its skeleton.

/** The number series, one row each, and the Admin's way to add one. */
export function NumberSeriesFrame({
  rows,
  canEdit,
  add,
}: {
  rows: ReactNode;
  canEdit: boolean;
  /** Shown to the Admin only. */
  add: ReactNode;
}) {
  const { title, description } = SETTINGS_CARDS.numberSeries;
  return (
    <Card>
      <SettingsCardHeading
        title={title}
        description={canEdit ? description : `${description} Nur Admins ändern die Nummernkreise.`}
      />
      <CardContent className="space-y-4">
        <ul className="space-y-3">{rows}</ul>
        {canEdit && add}
      </CardContent>
    </Card>
  );
}

/** One series: its name, the next number, the kinds it serves, and the Admin's controls. */
export function NumberSeriesRow({
  name,
  nextNumber,
  kinds,
  children,
}: {
  name: ReactNode;
  nextNumber: ReactNode;
  kinds: readonly InvoiceKind[];
  children?: ReactNode;
}) {
  return (
    // The row's classes without `ListRow`: its mark would take the card's height out of the loading-screen check.
    <li className={listRowClassName(false, 'flex-col items-stretch gap-2 p-4')}>
      <div className="flex flex-wrap items-center gap-2">{name}</div>
      <p className="text-sm text-muted-foreground">
        {nextNumber}
        {' · '}
        {kinds.length === 0
          ? 'Für keine Rechnungsart'
          : `Für ${kinds.map((kind) => INVOICE_KIND_LABELS[kind]).join(', ')}`}
      </p>
      {children}
    </li>
  );
}

function SaveFooter({ children }: { children: ReactNode }) {
  return (
    <CardFooter className="flex flex-col items-start gap-3 border-t sm:flex-row sm:items-center sm:justify-between">
      {children}
    </CardFooter>
  );
}

/** Each kind's series, under the card's heading; `save` is the Admin's footer. */
export function KindSeriesBody({ fields, save }: { fields: ReactNode; save: ReactNode }) {
  return (
    <>
      <CardContent className="grid gap-4 sm:grid-cols-2">{fields}</CardContent>
      {save && <SaveFooter>{save}</SaveFooter>}
    </>
  );
}

/** The payment terms' heading; who may not change them reads why. */
export function PaymentTermsHeading({ canEdit, pending }: { canEdit: boolean; pending?: ReactNode }) {
  return (
    <SettingsCardHeading
      {...SETTINGS_CARDS.paymentTerms}
      description={canEdit ? undefined : 'Nur Admins ändern diese Einstellungen.'}
      pending={pending}
    />
  );
}

/** The payment terms' fields, under the card's heading; `save` is the Admin's footer. */
export function PaymentTermsBody({ fields, save }: { fields: ReactNode; save: ReactNode }) {
  return (
    <>
      <CardContent>
        <div className="grid gap-4 sm:grid-cols-3">{fields}</div>
      </CardContent>
      {save && <SaveFooter>{save}</SaveFooter>}
    </>
  );
}

/** The release switch: the checkbox with what it does. */
export function InvoiceReleaseFrame({
  canEdit,
  pending,
  checkbox,
  required,
  children,
}: {
  canEdit: boolean;
  pending?: ReactNode;
  checkbox: ReactNode;
  required: boolean;
  /** The switch's error. */
  children?: ReactNode;
}) {
  return (
    <Card>
      <SettingsCardHeading
        {...SETTINGS_CARDS.invoiceRelease}
        description={canEdit ? undefined : 'Nur Admins ändern diese Einstellung.'}
        pending={pending}
      />
      <CardContent className="space-y-3">
        <label className="flex items-start gap-2 text-sm">
          {checkbox}
          <span className="font-medium">
            Rechnungen brauchen Freigabe
            <span className="block font-normal text-muted-foreground">
              Das Büro bereitet Rechnungen vor und legt sie zur Freigabe vor. Nur Admins stellen sie aus und
              stornieren sie.
              {required && ' Schaltest du die Freigabe aus, werden vorgelegte Rechnungen wieder Entwürfe.'}
            </span>
          </span>
        </label>
        {children}
      </CardContent>
    </Card>
  );
}

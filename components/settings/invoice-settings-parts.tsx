import type { ReactElement, ReactNode } from 'react';

import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { SettingsFieldPlaceholder } from '@/components/settings/settings-field-placeholder';
import { SettingsCheckboxRow } from '@/components/settings/settings-checkbox-row';
import { FormDisclosureSkeleton } from '@/components/ui/form-disclosure';
import { SettingsNote } from '@/components/settings/settings-note';
import { FormPair } from '@/components/shared/form-layout';
import { Button, BUTTON_WIDTH } from '@/components/ui/button';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import { ErrorText } from '@/components/ui/error-text';
import { skeletonProps } from '@/components/ui/skeleton';
import { INVOICE_KIND_LABELS, INVOICE_KINDS, type InvoiceKind } from '@/lib/invoices/types';

// Einstellungen → Rechnungen: what the page and its loading screen share.

export const SERIES_GROUP = { id: 'nummernkreise', ...SETTINGS_CARDS.numberSeries } as const;
/** Büro reads the series. */
export const SERIES_READ_GROUP = {
  ...SERIES_GROUP,
  description: `${SERIES_GROUP.description} Nur Admins ändern die Nummernkreise.`,
} as const;
export const KINDS_GROUP = { id: 'rechnungsarten', ...SETTINGS_CARDS.kindSeries } as const;
/** Büro reads which series each kind takes. */
export const KINDS_READ_GROUP = {
  ...KINDS_GROUP,
  description: `${KINDS_GROUP.description} Nur Admins ändern diese Einstellungen.`,
} as const;
export const KINDS_SUBMIT = { label: 'Speichern' } as const;

/** The number series in divided rows, then the Admin's way to add one. */
export function NumberSeriesList({ rows, add }: { rows: ReactNode; add: ReactNode }) {
  return (
    <div className="min-w-0">
      <ul className="divide-y">{rows}</ul>
      {add && <div className="border-t pt-3.5">{add}</div>}
    </div>
  );
}

/** One series: its name, the next number, the kinds it serves, and the Admin's controls. */
export function NumberSeriesRow({
  name,
  state,
  nextNumber,
  kinds,
  children,
}: {
  name: ReactNode;
  state?: ReactNode;
  /** Null once the series is used up. */
  nextNumber: ReactNode;
  kinds: readonly InvoiceKind[];
  children?: ReactNode;
}) {
  return (
    <li className="grid grid-cols-1 gap-2 py-3.5 first:pt-0">
      <div className="flex flex-wrap items-center gap-2 text-action">
        <span className="min-w-0 font-medium wrap-anywhere">{name}</span>
        {state}
      </div>
      <p className="text-action tabular-nums text-muted-foreground wrap-anywhere">
        {nextNumber === null ? (
          'Ausgeschöpft: Es gibt keine weitere Nummer.'
        ) : (
          <>
            Nächste Nummer <span className="font-medium text-foreground">{nextNumber}</span>
          </>
        )}
        {' · '}
        {kinds.length === 0
          ? 'Für keine Rechnungsart'
          : `Für ${kinds.map((kind) => INVOICE_KIND_LABELS[kind]).join(', ')}`}
      </p>
      {children && <div className="grid grid-cols-1 gap-3">{children}</div>}
    </li>
  );
}

/** One series that serves every kind, as a new organization has it, while the series load. */
export function NumberSeriesPlaceholder({ canEdit }: { canEdit: boolean }) {
  const text = (words: string) => (
    <span {...skeletonProps()}>
      <span className="invisible">{words}</span>
    </span>
  );
  return (
    <NumberSeriesList
      rows={
        <NumberSeriesRow name={text('Standard')} nextNumber={text('RE-2026-001')} kinds={INVOICE_KINDS}>
          {canEdit && <FormDisclosureSkeleton className="w-24" />}
        </NumberSeriesRow>
      }
      add={canEdit && <FormDisclosureSkeleton className="w-48" />}
    />
  );
}

export function InvoiceCheckbox({
  label,
  checkbox,
  note,
  noteId,
}: {
  label: string;
  checkbox: ReactNode;
  note: string;
  noteId: string;
}) {
  return (
    <div>
      <div className="relative flex items-center gap-2">
        <SettingsCheckboxRow label={label} checkbox={checkbox} />
      </div>
      <div id={noteId} className="-mt-1.5">
        <SettingsNote text={note} />
      </div>
    </div>
  );
}

const FIXED_NOTE =
  'Seit der ersten ausgestellten Rechnung bleiben Präfix, Jahr, Stellen und Nummer fest, damit keine Nummer fehlt oder doppelt vorkommt.';

/** The fields of one series: name and prefix, digits and next number, then the year and the state. */
export function SeriesFieldsFrame({
  fixed,
  name,
  prefix,
  minDigits,
  nextNumber,
  withYear,
  active,
}: {
  /** An invoice was issued from the series, so the note says what stays as it is. */
  fixed: boolean;
} & Record<'name' | 'prefix' | 'minDigits' | 'nextNumber' | 'withYear' | 'active', ReactElement>) {
  return (
    <div className="grid grid-cols-1 gap-4 md:gap-4.5">
      {fixed && <SettingsNote text={FIXED_NOTE} />}
      <FormPair>
        {name}
        {prefix}
      </FormPair>
      <FormPair>
        {minDigits}
        {nextNumber}
      </FormPair>
      {withYear}
      {active}
    </div>
  );
}

/**
 * The save of one series below its fields, and at the left, below it on phones, the removal of one that
 * may go. The page's filled button is another form's.
 */
export function SeriesActions({
  label,
  pending,
  failure,
  remove,
}: {
  label: string;
  pending: boolean;
  failure: string | null;
  remove?: { pending: boolean; failure: string | null; onClick: () => void } | undefined;
}) {
  const width = BUTTON_WIDTH['form-submit'];
  return (
    <div className="mt-4 grid grid-cols-1 gap-4">
      <ErrorText>{failure}</ErrorText>
      <ErrorText>{remove?.failure}</ErrorText>
      <div className="flex flex-col-reverse justify-end gap-2 md:flex-row">
        {remove && (
          <div className="flex md:flex-1">
            <Button
              type="button"
              variant="outline"
              className={width}
              pending={remove.pending}
              onClick={remove.onClick}
            >
              Entfernen
            </Button>
          </div>
        )}
        <Button type="submit" variant="outline" className={width} pending={pending}>
          {label}
        </Button>
      </div>
    </div>
  );
}

/** Each kind's series, in the order an Auftrag bills them. */
export function KindSeriesPairs({ field }: { field: (kind: InvoiceKind, label: string) => ReactElement }) {
  const of = (kind: InvoiceKind) => field(kind, INVOICE_KIND_LABELS[kind]);
  const [standard, advance, progress, final] = INVOICE_KINDS;
  return (
    <div className="grid grid-cols-1 gap-4 md:gap-4.5">
      <FormPair>
        {of(standard)}
        {of(advance)}
      </FormPair>
      <FormPair>
        {of(progress)}
        {of(final)}
      </FormPair>
    </div>
  );
}

export const KINDS_PLACEHOLDER = (
  <KindSeriesPairs field={(_, label) => <SettingsFieldPlaceholder text={{ label }} />} />
);

/** The settings page's card around a group, until the page draws its own frame. */
export function GroupCard({ children }: { children: ReactNode }) {
  return (
    <Card>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function SaveFooter({ children }: { children: ReactNode }) {
  return (
    <CardFooter className="flex flex-col items-start gap-3 border-t sm:flex-row sm:items-center sm:justify-between">
      {children}
    </CardFooter>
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

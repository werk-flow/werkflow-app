import type { ReactElement, ReactNode } from 'react';

import { SETTINGS_CARDS, SETTINGS_FIELDS } from '@/components/settings/settings-card-texts';
import { SettingsCheckboxRow } from '@/components/settings/settings-checkbox-row';
import { SettingsFieldPlaceholder } from '@/components/settings/settings-field-placeholder';
import { SettingsNote } from '@/components/settings/settings-note';
import { FormPair } from '@/components/shared/form-layout';
import { Button, BUTTON_WIDTH } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { FormDisclosureSkeleton } from '@/components/ui/form-disclosure';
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
export const TERMS_GROUP = { id: 'zahlungsbedingungen', ...SETTINGS_CARDS.paymentTerms } as const;
export const TERMS_READ_GROUP = {
  ...TERMS_GROUP,
  description: 'Nur Admins ändern diese Einstellungen.',
} as const;
export const TERMS_SUBMIT = { label: 'Speichern' } as const;
export const RELEASE_GROUP = { id: 'freigabe', ...SETTINGS_CARDS.invoiceRelease } as const;
export const RELEASE_READ_GROUP = {
  ...RELEASE_GROUP,
  description: 'Nur Admins ändern diese Einstellung.',
} as const;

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
  pending,
  loading = false,
  error,
}: {
  label: string;
  checkbox: ReactNode;
  note: string;
  noteId: string;
  pending?: ReactNode;
  loading?: boolean;
  error?: string | null;
}) {
  return (
    <div>
      <div className="relative flex items-center gap-2">
        <SettingsCheckboxRow label={label} checkbox={checkbox} />
        {pending}
      </div>
      <div id={noteId} className="-mt-1.5 space-y-1.5">
        <SettingsNote text={note} loading={loading} />
        <ErrorText>{error}</ErrorText>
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

type TermsField = 'paymentDueDays' | 'discountPercent' | 'discountDays';

/** The terms of a new draft: the Zahlungsziel, then the Skonto with its days. */
export function PaymentTermsFrame({
  field,
}: {
  field: (key: TermsField, text: { label: string; required?: boolean }) => ReactElement;
}) {
  const of = (key: TermsField) => field(key, SETTINGS_FIELDS[key]);
  return (
    <div className="grid grid-cols-1 gap-4 md:gap-4.5">
      {of('paymentDueDays')}
      <FormPair>
        {of('discountPercent')}
        {of('discountDays')}
      </FormPair>
    </div>
  );
}

const RELEASE_NOTE =
  'Das Büro bereitet Rechnungen vor und legt sie zur Freigabe vor. Nur Admins stellen sie aus und stornieren sie.';
const RELEASE_WARNING = 'Schaltest du die Freigabe aus, werden vorgelegte Rechnungen wieder Entwürfe.';
export const RELEASE_NOTE_ID = 'invoice-release-note';

/** The release switch with what it does, and with what turning it off does. */
export function InvoiceReleaseFrame({
  checkbox,
  required,
  pending,
  failure = null,
}: {
  checkbox: ReactNode;
  /** Null while the value loads. */
  required: boolean | null;
  pending?: ReactNode;
  failure?: string | null;
}) {
  return (
    <InvoiceCheckbox
      label="Rechnungen brauchen Freigabe"
      note={required ? `${RELEASE_NOTE} ${RELEASE_WARNING}` : RELEASE_NOTE}
      noteId={RELEASE_NOTE_ID}
      loading={required === null}
      pending={pending}
      checkbox={checkbox}
      error={failure}
    />
  );
}

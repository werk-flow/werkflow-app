'use client';

import { MountFallback } from '@/components/shared/mount-boundary';
import { useState } from 'react';
import dynamic from 'next/dynamic';

import { Badge } from '@/components/ui/badge';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SettingsCardSkeleton } from '@/components/loading-states/settings-card-skeleton';
import { Checkbox } from '@/components/ui/checkbox';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { Input } from '@/components/ui/input';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { InvoiceNumbering, InvoiceNumberSeries, NumberSeriesValues } from '@/lib/invoices/settings';
import { deleteInvoiceNumberSeries, saveInvoiceNumberSeries } from '@/lib/invoices/settings-actions';
import { INVOICE_KIND_LABELS, INVOICE_KINDS, type InvoiceKind } from '@/lib/invoices/types';
import { NOTHING_TO_SAVE } from '@/lib/settings/save-answers';
import { parseWholeNumberInput } from '@/lib/ui/decimal';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

// The kind card's SearchableSelect loads in its own chunk group. Imported
// statically, it made Turbopack regroup the chunks the Mitarbeiter settings and
// the Inventar page share: one script more on each (audit:lab:office).
const KindSeriesCard = dynamic(() => import('./invoice-kind-series').then((mod) => mod.KindSeriesCard), {
  loading: () => (
    <MountFallback source="code">{<SettingsCardSkeleton fieldCount={4} footer />}</MountFallback>
  ),
});

const MESSAGES: Readonly<Record<string, string>> = {
  organization_changed:
    'Du hast inzwischen die Organisation gewechselt. Lade die Seite neu, bevor du Einstellungen speicherst.',
  not_authorized: 'Nur Admins ändern die Nummernkreise.',
  stale_version: 'Jemand hat den Nummernkreis inzwischen geändert. Lade die Seite neu.',
  invoice_year_changed:
    'Inzwischen hat ein neues Jahr begonnen, und der Nummernkreis beginnt wieder bei 1. Lade die Seite neu und prüfe die nächste Nummer.',
  invoice_series_not_found: 'Diesen Nummernkreis gibt es nicht mehr. Lade die Seite neu.',
  invoice_series_name_taken: 'Es gibt schon einen Nummernkreis mit diesem Namen.',
  invoice_series_prefix_taken:
    'Ein anderer Nummernkreis könnte mit diesem Präfix dieselben Nummern vergeben. Wähle ein Präfix, das sich durch einen Buchstaben unterscheidet.',
  invoice_series_in_use: 'Eine Rechnungsart nutzt diesen Nummernkreis. Ordne sie zuerst einem anderen zu.',
  invoice_numbers_fixed:
    'Aus diesem Nummernkreis wurde schon eine Rechnung ausgestellt. Er bleibt bestehen; du kannst ihn inaktiv setzen.',
  save_failed: 'Die Änderung konnte nicht gespeichert werden. Bitte versuche es erneut.',
  delete_failed: 'Der Nummernkreis konnte nicht entfernt werden. Bitte versuche es erneut.',
};
const seriesFailureMessage = (error: string | undefined) =>
  describeFailure(error ?? 'save_failed', MESSAGES, MESSAGES.save_failed ?? '');

type SeriesForm = {
  name: string;
  prefix: string;
  withYear: boolean;
  minDigits: string;
  nextNumber: string;
  active: boolean;
};

const NEW_SERIES: SeriesForm = {
  name: '',
  prefix: '',
  withYear: true,
  minDigits: '3',
  nextNumber: '1',
  active: true,
};

function seriesFormOf(series: InvoiceNumberSeries): SeriesForm {
  return {
    name: series.name,
    prefix: series.numberPrefix,
    withYear: series.numberWithYear,
    minDigits: String(series.numberMinDigits),
    nextNumber: String(series.nextNumber),
    active: series.active,
  };
}

/** The typed series, or the message of each field at fault, keyed by the field ids under `idOf`. */
function parseSeriesForm(
  form: SeriesForm,
  idOf: (field: string) => string,
  numberYear: number,
): { ok: true; values: NumberSeriesValues } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const name = form.name.trim();
  if (name === '' || name.length > 60) errors[idOf('name')] = 'Gib einen Namen mit höchstens 60 Zeichen an.';
  if (!/^[A-Za-z0-9._/-]{0,20}$/.test(form.prefix.trim())) {
    errors[idOf('prefix')] = 'Höchstens 20 Zeichen: Buchstaben, Ziffern und . _ / -.';
  }
  const minDigits = parseWholeNumberInput(form.minDigits, 1, 10);
  if (minDigits === null) errors[idOf('minDigits')] = 'Gib eine Zahl von 1 bis 10 an.';
  const nextNumber = parseWholeNumberInput(form.nextNumber, 1, 999_999_999);
  if (nextNumber === null) errors[idOf('nextNumber')] = 'Gib eine ganze Zahl ab 1 an.';
  if (Object.keys(errors).length > 0 || minDigits === null || nextNumber === null)
    return { ok: false, errors };
  return {
    ok: true,
    values: {
      name,
      numberPrefix: form.prefix.trim(),
      numberWithYear: form.withYear,
      numberMinDigits: minDigits,
      nextNumber,
      numberYear,
      active: form.active,
    },
  };
}

/** The field a refusal of the save points at. */
const FIELD_OF_REFUSAL: Readonly<Record<string, string>> = {
  invoice_series_name_taken: 'name',
  invoice_series_prefix_taken: 'prefix',
};

/** The form's text, its errors, and the save of one series, or of a new one (`series` null). */
function useSeriesSave(
  organizationId: string,
  series: InvoiceNumberSeries | null,
  numberYear: number,
  onSaved: () => void,
) {
  const { showBanner } = useBanner();
  const [form, setForm] = useState(() => (series ? seriesFormOf(series) : NEW_SERIES));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const { run, isPending } = useServerAction(saveInvoiceNumberSeries);
  const idOf = (field: string) => `invoice-series-${series?.id ?? 'new'}-${field}`;
  const showErrors = (fieldErrors: Record<string, string>) => {
    setErrors(fieldErrors);
    focusFirstInvalidField(fieldErrors);
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseSeriesForm(form, idOf, numberYear);
    setErrors({});
    if (!parsed.ok) return showErrors(parsed.errors);
    if (series && JSON.stringify(form) === JSON.stringify(seriesFormOf(series))) {
      showBanner(NOTHING_TO_SAVE);
      return;
    }
    setFailure(null);
    const result = await run({
      organizationId,
      series: series ? { id: series.id, expectedVersion: series.version } : null,
      values: parsed.values,
    }).catch(() => null);
    if (!result?.success) {
      const field = FIELD_OF_REFUSAL[result?.error ?? ''];
      if (field) return showErrors({ [idOf(field)]: seriesFailureMessage(result?.error) });
      setFailure(seriesFailureMessage(result?.error));
      return;
    }
    showBanner({
      variant: 'success',
      message: series ? 'Nummernkreis gespeichert.' : 'Nummernkreis angelegt.',
    });
    onSaved();
  };
  const update = <Key extends keyof SeriesForm>(field: Key, value: SeriesForm[Key]) =>
    setForm({ ...form, [field]: value });
  return { form, update, idOf, errors, failure, isPending, submit };
}

type SeriesFieldsProps = Pick<ReturnType<typeof useSeriesSave>, 'form' | 'update' | 'idOf' | 'errors'> & {
  disabled: boolean;
  fixed: boolean;
};

/** Name, prefix, digits, next number, year and state; a fixed series keeps all but its name and state. */
function SeriesFields({ form, update, idOf, errors, disabled, fixed }: SeriesFieldsProps) {
  const text = (field: 'name' | 'prefix' | 'minDigits' | 'nextNumber', label: string, locked: boolean) => (
    <Field label={label} htmlFor={idOf(field)} required={field === 'name'} error={errors[idOf(field)]}>
      <Input
        value={form[field]}
        onChange={(event) => update(field, event.target.value)}
        inputMode={field === 'minDigits' || field === 'nextNumber' ? 'numeric' : undefined}
        maxLength={field === 'name' ? 60 : field === 'prefix' ? 20 : undefined}
        placeholder={field === 'name' ? 'zum Beispiel Kundendienst' : undefined}
        autoComplete="off"
        disabled={disabled || locked}
      />
    </Field>
  );
  const check = (field: 'withYear' | 'active', label: string, hint: string, locked: boolean) => (
    <label className="flex items-start gap-2 text-sm">
      <Checkbox
        checked={form[field]}
        disabled={disabled || locked}
        onCheckedChange={(checked) => update(field, checked === true)}
      />
      <span className="font-medium">
        {label}
        <span className="block font-normal text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        {text('name', 'Name', false)}
        {text('prefix', 'Präfix', fixed)}
        {text('minDigits', 'Mindestens Stellen', fixed)}
        {text('nextNumber', 'Nächste Nummer', fixed)}
      </div>
      {check(
        'withYear',
        'Jahr in der Nummer',
        'Die Nummer enthält das Jahr des Rechnungsdatums und beginnt jedes Jahr wieder bei 1.',
        fixed,
      )}
      {check(
        'active',
        'Aktiv',
        'Nur einem aktiven Nummernkreis ordnest du Rechnungsarten zu. Stornorechnungen bleiben im Nummernkreis ihrer Rechnung.',
        false,
      )}
    </>
  );
}

/**
 * The form of one series, or of a new one (`series` null). A series with an
 * issued invoice keeps prefix, year, digits and number; its name and whether
 * it is active still change.
 */
function SeriesEditor({
  organizationId,
  series,
  numberYear,
  onSaved,
}: {
  organizationId: string;
  series: InvoiceNumberSeries | null;
  numberYear: number;
  onSaved: () => void;
}) {
  const { form, update, idOf, errors, failure, isPending, submit } = useSeriesSave(
    organizationId,
    series,
    numberYear,
    onSaved,
  );
  const fixed = series?.numbersFixed ?? false;
  return (
    <form onSubmit={submit} noValidate className="space-y-4 pt-3">
      {fixed && (
        <p className="text-sm text-muted-foreground">
          Seit der ersten ausgestellten Rechnung bleiben Präfix, Jahr, Stellen und Nummer fest, damit keine
          Nummer fehlt oder doppelt vorkommt.
        </p>
      )}
      <SeriesFields
        form={form}
        update={update}
        idOf={idOf}
        errors={errors}
        disabled={isPending}
        fixed={fixed}
      />
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <ErrorText>{failure}</ErrorText>
        <Button type="submit" pending={isPending} className="sm:ml-auto">
          {series ? 'Nummernkreis speichern' : 'Nummernkreis anlegen'}
        </Button>
      </div>
    </form>
  );
}

/** Removes a series that never issued a number and serves no kind. */
function RemoveSeriesButton({
  organizationId,
  series,
}: {
  organizationId: string;
  series: InvoiceNumberSeries;
}) {
  const { showBanner } = useBanner();
  const [failure, setFailure] = useState<string | null>(null);
  const { run, isPending } = useServerAction(deleteInvoiceNumberSeries);
  const remove = async () => {
    setFailure(null);
    const result = await run({ organizationId, seriesId: series.id, expectedVersion: series.version }).catch(
      () => null,
    );
    if (!result?.success) {
      setFailure(describeFailure(result?.error ?? 'delete_failed', MESSAGES, MESSAGES.delete_failed ?? ''));
      return;
    }
    showBanner({ variant: 'success', message: `Nummernkreis „${series.name}“ entfernt.` });
  };
  return (
    <div className="flex flex-col items-start gap-2">
      <Button type="button" variant="outline" size="sm" pending={isPending} onClick={() => void remove()}>
        Entfernen
      </Button>
      <ErrorText>{failure}</ErrorText>
    </div>
  );
}

function SeriesRow({
  organizationId,
  series,
  kinds,
  numberYear,
  canEdit,
}: {
  organizationId: string;
  series: InvoiceNumberSeries;
  kinds: InvoiceKind[];
  numberYear: number;
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(0);
  return (
    <li className="space-y-2 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{series.name}</span>
        {!series.active && <Badge>Inaktiv</Badge>}
      </div>
      <p className="text-sm text-muted-foreground">
        {series.nextInvoiceNumber === null ? (
          'Ausgeschöpft: Es gibt keine weitere Nummer.'
        ) : (
          <>
            Nächste Nummer <span className="font-medium text-foreground">{series.nextInvoiceNumber}</span>
          </>
        )}
        {' · '}
        {kinds.length === 0
          ? 'Für keine Rechnungsart'
          : `Für ${kinds.map((kind) => INVOICE_KIND_LABELS[kind]).join(', ')}`}
      </p>
      {canEdit && (
        <div className="space-y-3">
          {!series.numbersFixed && kinds.length === 0 && (
            <RemoveSeriesButton organizationId={organizationId} series={series} />
          )}
          <FormDisclosure label="Bearbeiten" key={editing}>
            {/* A new Berlin year or new saved values mount a new form, so last year's number never saves. */}
            <SeriesEditor
              key={`${numberYear}:${series.numbersFixed}:${JSON.stringify(seriesFormOf(series))}`}
              organizationId={organizationId}
              series={series}
              numberYear={numberYear}
              onSaved={() => setEditing((count) => count + 1)}
            />
          </FormDisclosure>
        </div>
      )}
    </li>
  );
}

/**
 * Einstellungen → Rechnungen: the organization's number series, each with the
 * number its next invoice takes, and the series of each kind. Admin adds,
 * edits and removes series and chooses the kinds; Büro reads them. New saved
 * values or another organization mount new forms.
 */
export function InvoiceNumberSeriesSettings({
  organizationId,
  numbering,
  canEdit,
}: {
  organizationId: string;
  numbering: InvoiceNumbering;
  canEdit: boolean;
}) {
  const [added, setAdded] = useState(0);
  const { numberYear } = numbering;
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Nummernkreise</CardTitle>
          <CardDescription>
            Jeder Nummernkreis vergibt seine Nummern lückenlos und nur einmal. Einen neuen Nummernkreis
            startest du mit der nächsten Nummer deiner bisherigen Software.
            {!canEdit && ' Nur Admins ändern die Nummernkreise.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ul className="space-y-3">
            {numbering.series.map((series) => (
              <SeriesRow
                key={`${organizationId}:${series.id}`}
                organizationId={organizationId}
                series={series}
                kinds={INVOICE_KINDS.filter((kind) => numbering.kinds[kind] === series.id)}
                numberYear={numberYear}
                canEdit={canEdit}
              />
            ))}
          </ul>
          {canEdit && (
            <FormDisclosure label="Nummernkreis hinzufügen" key={`${organizationId}:${added}`}>
              <SeriesEditor
                key={numberYear}
                organizationId={organizationId}
                series={null}
                numberYear={numberYear}
                onSaved={() => setAdded((count) => count + 1)}
              />
            </FormDisclosure>
          )}
        </CardContent>
      </Card>
      <KindSeriesCard
        key={`${organizationId}:${JSON.stringify(numbering.kinds)}`}
        organizationId={organizationId}
        numbering={numbering}
        canEdit={canEdit}
      />
    </>
  );
}

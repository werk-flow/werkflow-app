'use client';

import { useState } from 'react';

import { useKindSeriesGroup } from '@/components/settings/invoice-kind-series';
import {
  GroupCard,
  InvoiceCheckbox,
  NumberSeriesList,
  NumberSeriesRow,
  SERIES_GROUP,
  SERIES_READ_GROUP,
  SeriesActions,
  SeriesFieldsFrame,
} from '@/components/settings/invoice-settings-parts';
import { useSavedValues } from '@/components/settings/use-saved-values';
import { FormGroupBody, type FormGroupProps } from '@/components/shared/form-body';
import { StatusPill } from '@/components/ui/badge';
import { useBanner } from '@/components/ui/banner';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { Input } from '@/components/ui/input';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { InvoiceNumbering, InvoiceNumberSeries, NumberSeriesValues } from '@/lib/invoices/settings';
import { deleteInvoiceNumberSeries, saveInvoiceNumberSeries } from '@/lib/invoices/settings-actions';
import { INVOICE_KINDS, type InvoiceKind } from '@/lib/invoices/types';
import { NOTHING_TO_SAVE } from '@/lib/settings/save-answers';
import { parseWholeNumberInput } from '@/lib/ui/decimal';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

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

const ADD_SERIES = 'Nummernkreis hinzufügen';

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

type SeriesDisclosureProps = {
  organizationId: string;
  series: InvoiceNumberSeries | null;
  numberYear: number;
  /** Only for a series that never issued a number and serves no kind. */
  removal?: ReturnType<typeof useSeriesRemoval> | undefined;
};

type SeriesEditorProps = SeriesDisclosureProps & {
  run: typeof saveInvoiceNumberSeries;
  isPending: boolean;
  onSaved: () => void;
};

/** The form's text, its errors, and the save of one series, or of a new one (`series` null). */
function useSeriesSave({ organizationId, series, numberYear, run, isPending, onSaved }: SeriesEditorProps) {
  const { showBanner } = useBanner();
  const [form, setForm] = useState(() => (series ? seriesFormOf(series) : NEW_SERIES));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const idOf = (field: string) => `invoice-series-${series?.id ?? 'new'}-${field}`;
  const showErrors = (fieldErrors: Record<string, string>) => {
    setErrors(fieldErrors);
    focusFirstInvalidField(fieldErrors);
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isPending) return;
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
  /** The texts turn read-only and not disabled, so a refused field can take the focus. */
  saving: boolean;
  fixed: boolean;
};

/** Name, prefix, digits, next number, year and state; a fixed series keeps all but its name and state. */
function SeriesFields({ form, update, idOf, errors, saving, fixed }: SeriesFieldsProps) {
  const text = (field: 'name' | 'prefix' | 'minDigits' | 'nextNumber', label: string, locked: boolean) => (
    <Field
      density="form"
      label={label}
      htmlFor={idOf(field)}
      required={field === 'name'}
      error={errors[idOf(field)]}
    >
      <Input
        value={form[field]}
        onChange={(event) => update(field, event.target.value)}
        inputMode={field === 'minDigits' || field === 'nextNumber' ? 'numeric' : undefined}
        maxLength={field === 'name' ? 60 : field === 'prefix' ? 20 : undefined}
        placeholder={field === 'name' ? 'zum Beispiel Kundendienst' : undefined}
        autoComplete="off"
        readOnly={saving}
        disabled={locked}
      />
    </Field>
  );
  const check = (field: 'withYear' | 'active', label: string, note: string, locked: boolean) => (
    <InvoiceCheckbox
      label={label}
      note={note}
      noteId={idOf(`${field}-note`)}
      checkbox={
        <ListCheckbox
          checked={form[field]}
          disabled={saving || locked}
          aria-describedby={idOf(`${field}-note`)}
          onCheckedChange={(checked) => update(field, checked === true)}
        />
      }
    />
  );
  return (
    <SeriesFieldsFrame
      fixed={fixed}
      name={text('name', 'Name', false)}
      prefix={text('prefix', 'Präfix', fixed)}
      minDigits={text('minDigits', 'Mindestens Stellen', fixed)}
      nextNumber={text('nextNumber', 'Nächste Nummer', fixed)}
      withYear={check(
        'withYear',
        'Jahr in der Nummer',
        'Die Nummer enthält das Jahr des Rechnungsdatums und beginnt jedes Jahr wieder bei 1.',
        fixed,
      )}
      active={check(
        'active',
        'Aktiv',
        'Nur einem aktiven Nummernkreis ordnest du Rechnungsarten zu. Stornorechnungen bleiben im Nummernkreis ihrer Rechnung.',
        false,
      )}
    />
  );
}

/** Closing would discard a pending draft before a refusal could return focus to its field. */
function SeriesDisclosure(props: SeriesDisclosureProps) {
  const { series, numberYear } = props;
  const [saved, setSaved] = useState(0);
  const { run, isPending } = useServerAction(saveInvoiceNumberSeries);
  return (
    <FormDisclosure
      key={saved}
      label={series ? 'Bearbeiten' : ADD_SERIES}
      labelSuffix={series ? `, Nummernkreis ${series.name}` : ''}
      disabled={isPending}
    >
      {/* A new Berlin year or new saved values mount a new form, so last year's number never saves. */}
      <SeriesEditor
        key={
          series ? `${numberYear}:${series.numbersFixed}:${JSON.stringify(seriesFormOf(series))}` : numberYear
        }
        {...props}
        run={run}
        isPending={isPending}
        onSaved={() => setSaved((count) => count + 1)}
      />
    </FormDisclosure>
  );
}

function SeriesEditor(props: SeriesEditorProps) {
  const { series, removal } = props;
  const { form, update, idOf, errors, failure, isPending, submit } = useSeriesSave(props);
  return (
    <form method="post" aria-label={series?.name ?? ADD_SERIES} onSubmit={submit} noValidate>
      <SeriesFields
        form={form}
        update={update}
        idOf={idOf}
        errors={errors}
        saving={isPending}
        fixed={series?.numbersFixed ?? false}
      />
      <SeriesActions
        label={series ? 'Nummernkreis speichern' : 'Nummernkreis anlegen'}
        pending={isPending}
        failure={failure}
        remove={removal}
      />
    </form>
  );
}

/** Removes a series. The row holds it, so a refusal outlives a closed editor. */
function useSeriesRemoval(organizationId: string, series: InvoiceNumberSeries, eligible: boolean) {
  const { showBanner } = useBanner();
  const { values, change } = useSavedValues<{ failure: string | null }>(
    `${series.version}:${eligible}`,
    () => ({ failure: null }),
  );
  const { run, isPending } = useServerAction(deleteInvoiceNumberSeries);
  const remove = async () => {
    change({ failure: null });
    const result = await run({ organizationId, seriesId: series.id, expectedVersion: series.version }).catch(
      () => null,
    );
    if (!result?.success) {
      change({
        failure: describeFailure(result?.error ?? 'delete_failed', MESSAGES, MESSAGES.delete_failed ?? ''),
      });
      return;
    }
    showBanner({ variant: 'success', message: `Nummernkreis „${series.name}“ entfernt.` });
  };
  return { pending: isPending, failure: values.failure, onClick: () => void remove() };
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
  const eligible = canEdit && !series.numbersFixed && kinds.length === 0;
  const removal = useSeriesRemoval(organizationId, series, eligible);
  return (
    <NumberSeriesRow
      name={series.name}
      state={
        !series.active && (
          <StatusPill domain="invoiceSeries" state="inactive">
            Inaktiv
          </StatusPill>
        )
      }
      nextNumber={series.nextInvoiceNumber}
      kinds={kinds}
    >
      {canEdit && (
        <>
          <SeriesDisclosure
            organizationId={organizationId}
            series={series}
            numberYear={numberYear}
            removal={eligible ? removal : undefined}
          />
          <ErrorText>{removal.failure}</ErrorText>
        </>
      )}
    </NumberSeriesRow>
  );
}

type NumberSeriesProps = { organizationId: string; numbering: InvoiceNumbering; canEdit: boolean };

/** The organization's series, each with the number its next invoice takes. Admin adds, edits and removes them. */
function NumberSeries({ organizationId, numbering, canEdit }: NumberSeriesProps) {
  const { numberYear } = numbering;
  return (
    <NumberSeriesList
      rows={numbering.series.map((series) => (
        <SeriesRow
          key={series.id}
          organizationId={organizationId}
          series={series}
          kinds={INVOICE_KINDS.filter((kind) => numbering.kinds[kind] === series.id)}
          numberYear={numberYear}
          canEdit={canEdit}
        />
      ))}
      add={
        canEdit && <SeriesDisclosure organizationId={organizationId} series={null} numberYear={numberYear} />
      }
    />
  );
}

/** Another organization mounts new forms. */
function numberSeriesGroup(props: NumberSeriesProps): FormGroupProps<typeof SERIES_GROUP.id> {
  const content = <NumberSeries key={props.organizationId} {...props} />;
  return { ...(props.canEdit ? SERIES_GROUP : SERIES_READ_GROUP), state: { kind: 'read', content } };
}

/** Einstellungen → Rechnungen: the number series, and the series of each kind. Büro reads both. */
export function InvoiceNumberSeriesSettings(props: NumberSeriesProps) {
  const kinds = useKindSeriesGroup(props);
  return (
    <>
      <GroupCard>
        <FormGroupBody {...numberSeriesGroup(props)} primary={false} />
      </GroupCard>
      <GroupCard>
        <FormGroupBody {...kinds} primary={false} />
      </GroupCard>
    </>
  );
}

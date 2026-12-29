'use client';

import { useState } from 'react';

import type { RetryStale } from '@/components/dokumente/stale-record-guard';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { ActionResult } from '@/lib/action-result';
import { INVENTORY_UNITS, OFFERED_INVENTORY_UNITS } from '@/lib/inventory/units';
import { formatTaxRate } from '@/lib/document-rendering/format';
import {
  LEISTUNG_KIND_LABELS,
  LEISTUNG_KINDS,
  LEISTUNG_TAX_RATES,
  type LeistungListEntry,
} from '@/lib/price-catalog/types';
import {
  emptyLeistungFields,
  emptyLeistungPrice,
  leistungFieldErrors,
  leistungFieldsOf,
  leistungPriceErrors,
  type LeistungFieldsForm,
  type LeistungPriceForm,
} from './leistung-form-state';
import { LeistungPriceFields } from './leistung-price-fields';
import { useLeistungSave } from './use-leistung-save';

// E1's units; more than nine, so the choice searches.
const LEISTUNG_UNIT_OPTIONS = OFFERED_INVENTORY_UNITS.map((unit) => ({
  value: unit.code,
  label: unit.label,
}));

export type LeistungDialogSubmit =
  | { mode: 'create'; fields: LeistungFieldsForm; price: LeistungPriceForm }
  | { mode: 'edit'; leistungId: string; fields: LeistungFieldsForm };

/**
 * „Leistung anlegen“ with its first price, or „Leistung bearbeiten“ for the
 * master data of an existing one; its prices change in the price dialog.
 */
export function LeistungDialog({
  entry,
  retryStale,
  onClose,
  onSubmit,
}: {
  /** The Leistung to edit; none creates a new one. */
  entry: LeistungListEntry | null;
  retryStale: RetryStale;
  onClose: () => void;
  onSubmit: (submit: LeistungDialogSubmit) => Promise<ActionResult>;
}) {
  const [fields, setFields] = useState(() => (entry ? leistungFieldsOf(entry) : emptyLeistungFields()));
  const [price, setPrice] = useState(() => emptyLeistungPrice());
  const errors = {
    ...leistungFieldErrors(fields, entry ? 'edit' : 'create'),
    ...(entry ? {} : leistungPriceErrors(price, 'leistung-first')),
  };

  const save = useLeistungSave(
    errors,
    () =>
      onSubmit(entry ? { mode: 'edit', leistungId: entry.id, fields } : { mode: 'create', fields, price }),
    onClose,
    retryStale,
  );
  const unitLabel =
    OFFERED_INVENTORY_UNITS.find((offered) => offered.code === fields.unit)?.shortLabel ?? null;
  const masterData = (
    <>
      <LeistungTextFields fields={fields} onChange={setFields} errors={save.shownErrors} />
      <LeistungKindFields
        fields={fields}
        onChange={setFields}
        unitFixed={entry !== null}
        unitError={save.shownErrors['leistung-unit']}
      />
    </>
  );
  const firstPrice = (
    <LeistungPriceFields
      prefix="leistung-first"
      unitLabel={unitLabel}
      form={price}
      onChange={setPrice}
      errors={save.shownErrors}
    />
  );

  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose()}
      size="form"
      title={entry ? 'Leistung bearbeiten' : 'Leistung anlegen'}
      description={
        entry
          ? 'Die Preise änderst du unter „Preise“. Gesendete Angebote behalten ihre Angaben.'
          : 'Eine Leistung ohne Artikel, zum Beispiel Arbeitszeit, Anfahrt oder eine Pauschale.'
      }
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: save.onSubmit,
          submit: { label: entry ? 'Speichern' : 'Leistung anlegen', pending: save.pending },
          error: save.error,
          feedback: save.feedback,
          sections: [
            { fields: masterData },
            ...(entry ? [] : [{ title: 'Erster Preis', fields: firstPrice }]),
          ],
        },
      }}
    />
  );
}

/** Nummer, Name and Beschreibung. */
function LeistungTextFields({
  fields,
  onChange,
  errors,
}: {
  fields: LeistungFieldsForm;
  onChange: (fields: LeistungFieldsForm) => void;
  errors: Record<string, string | undefined>;
}) {
  return (
    <>
      <FormPair>
        <Field
          density="form"
          label="Nummer"
          htmlFor="leistung-number"
          required
          error={errors['leistung-number']}
        >
          <Input
            value={fields.leistungNumber}
            onChange={(event) => onChange({ ...fields, leistungNumber: event.target.value })}
            maxLength={40}
            autoComplete="off"
          />
        </Field>
        <Field density="form" label="Name" htmlFor="leistung-name" required error={errors['leistung-name']}>
          <Input
            value={fields.name}
            onChange={(event) => onChange({ ...fields, name: event.target.value })}
            maxLength={200}
            autoComplete="off"
          />
        </Field>
      </FormPair>
      <Field
        density="form"
        label="Beschreibung"
        htmlFor="leistung-description"
        description="Steht im Angebot unter dem Namen."
      >
        <Textarea
          value={fields.description}
          onChange={(event) => onChange({ ...fields, description: event.target.value })}
          maxLength={4000}
          rows={3}
        />
      </Field>
    </>
  );
}

/** Art, Einheit and MwSt. */
function LeistungKindFields({
  fields,
  onChange,
  unitFixed,
  unitError,
}: {
  fields: LeistungFieldsForm;
  onChange: (fields: LeistungFieldsForm) => void;
  unitFixed: boolean;
  unitError: string | undefined;
}) {
  return (
    <>
      <FormPair>
        <Field density="form" label="Art" htmlFor="leistung-kind" required>
          <Select
            value={fields.kind}
            onValueChange={(value) => {
              const kind = LEISTUNG_KINDS.find((candidate) => candidate === value);
              if (kind) onChange({ ...fields, kind });
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LEISTUNG_KINDS.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {LEISTUNG_KIND_LABELS[kind]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <LeistungUnitField
          unit={fields.unit}
          onChange={(unit) => onChange({ ...fields, unit })}
          fixed={unitFixed}
          error={unitError}
        />
      </FormPair>
      <Field density="form" label="MwSt." htmlFor="leistung-tax-rate" required>
        <Select
          value={String(fields.taxRate)}
          onValueChange={(value) => {
            const taxRate = LEISTUNG_TAX_RATES.find((rate) => String(rate) === value);
            if (taxRate !== undefined) onChange({ ...fields, taxRate });
          }}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LEISTUNG_TAX_RATES.map((rate) => (
              <SelectItem key={rate} value={String(rate)}>
                {formatTaxRate(rate)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </>
  );
}

/** An existing Leistung shows its unit without a choice. */
function LeistungUnitField({
  unit,
  onChange,
  fixed,
  error,
}: {
  unit: string;
  onChange: (unit: string) => void;
  fixed: boolean;
  error: string | undefined;
}) {
  if (fixed)
    return (
      <Field
        density="form"
        label="Einheit"
        htmlFor="leistung-unit"
        description="Bleibt, weil die Preise in ihr gelten. Für eine andere Einheit legst du eine neue Leistung an."
      >
        <Input
          value={INVENTORY_UNITS.find((candidate) => candidate.code === unit)?.label ?? 'Unbekannte Einheit'}
          readOnly
        />
      </Field>
    );
  return (
    <Field density="form" label="Einheit" htmlFor="leistung-unit" required error={error}>
      <SearchableSelect
        options={LEISTUNG_UNIT_OPTIONS}
        value={unit}
        placeholder="Einheit wählen"
        onChange={onChange}
        searchPlaceholder="Einheit suchen …"
        emptyMessage="Keine Einheit gefunden"
      />
    </Field>
  );
}

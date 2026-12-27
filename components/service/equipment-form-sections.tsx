'use client';

import { MapPin, User } from 'lucide-react';
import type { ReactElement } from 'react';

import { FormPair } from '@/components/shared/form-body';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import { parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import type { EquipmentDateKey, EquipmentFormMode } from './equipment-form-state';
import type { EquipmentFormController } from './use-equipment-form';

type EquipmentFormFieldsProps = Pick<EquipmentFormController, 'form' | 'updateField'>;

type EquipmentTextKey =
  | 'manufacturer'
  | 'model'
  | 'serialNumber'
  | 'productNumber'
  | 'operatorNumber'
  | 'sourceNumber'
  | 'warrantyProvider'
  | 'warrantyBasis';

/** One free-text field of the dialog. */
function EquipmentTextField({
  form,
  updateField,
  name,
  id,
  label,
  placeholder,
  maxLength,
}: EquipmentFormFieldsProps & {
  name: EquipmentTextKey;
  id: string;
  label: string;
  placeholder?: string;
  maxLength?: number;
}): ReactElement {
  return (
    <Field density="form" label={label} htmlFor={id}>
      <Input
        value={form[name] ?? ''}
        onChange={(event) => updateField(name, event.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
      />
    </Field>
  );
}

/** Customer, site and name: the first cells of the dialog's main grid. */
export function EquipmentAssignmentFields({
  controller,
  mode,
}: {
  controller: EquipmentFormController;
  mode: EquipmentFormMode;
}): ReactElement {
  const { form, setForm, updateField, fieldErrors, clientSearch, clientOption } = controller;
  return (
    <>
      <FormPair>
        <Field density="form" label="Kunde" htmlFor="equipment-client" required error={fieldErrors.clientId}>
          <SearchableSelect
            icon={User}
            value={form.clientId}
            disabled={mode !== 'create'}
            onChange={(value) =>
              setForm((current) => ({
                ...current,
                clientId: value,
                siteId: '',
                parentEquipmentId: null,
              }))
            }
            options={clientSearch.options}
            onSearchChange={clientSearch.onSearchChange}
            loading={clientSearch.loading}
            loadFailure={clientSearch.loadFailure}
            onLoadMore={clientSearch.onLoadMore}
            placeholder="Kunde auswählen"
            searchPlaceholder="Kunde suchen…"
          />
        </Field>
        <Field density="form" label="Einsatzort" htmlFor="equipment-site" required error={fieldErrors.siteId}>
          <SearchableSelect
            icon={MapPin}
            value={form.siteId}
            disabled={!form.clientId || mode !== 'create'}
            onChange={(value) =>
              setForm((current) => ({
                ...current,
                siteId: value,
                parentEquipmentId: null,
              }))
            }
            options={controller.siteOptions}
            loading={clientOption.loading}
            loadFailure={clientOption.loadFailure}
            placeholder="Einsatzort auswählen"
            searchPlaceholder="Einsatzort suchen…"
          />
        </Field>
      </FormPair>
      <Field density="form" label="Bezeichnung" htmlFor="equipment-name" required error={fieldErrors.name}>
        <Input
          value={form.name}
          onChange={(event) => updateField('name', event.target.value)}
          placeholder="z. B. Wärmepumpe Wohnhaus"
        />
      </Field>
    </>
  );
}

export function EquipmentTechnicalFields({
  form,
  updateField,
  mode,
}: EquipmentFormFieldsProps & { mode: EquipmentFormMode }): ReactElement {
  const fields = { form, updateField };
  const operator = (
    <EquipmentTextField {...fields} name="operatorNumber" id="equipment-operator" label="Betreiberkennung" />
  );
  return (
    <FormDisclosure label="Technische Angaben und Kennungen" defaultOpen={mode === 'edit'}>
      <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">
        <FormPair>
          <EquipmentTextField
            {...fields}
            name="manufacturer"
            id="equipment-manufacturer"
            label="Hersteller"
          />
          <EquipmentTextField {...fields} name="model" id="equipment-model" label="Modell" />
        </FormPair>
        <FormPair>
          <EquipmentTextField {...fields} name="serialNumber" id="equipment-serial" label="Seriennummer" />
          <EquipmentTextField
            {...fields}
            name="productNumber"
            id="equipment-product"
            label="Hersteller- oder Artikelnummer"
          />
        </FormPair>
        {/* A replacement is a new device: it does not take the predecessor's old number. */}
        {mode === 'replace' ? (
          operator
        ) : (
          <FormPair>
            {operator}
            <EquipmentTextField
              {...fields}
              name="sourceNumber"
              id="equipment-source-number"
              label="Nummer im Altsystem"
              placeholder="Nummer aus dem bisherigen Programm"
              maxLength={100}
            />
          </FormPair>
        )}
        <Field density="form" label="Technische Hinweise" htmlFor="equipment-notes">
          <Textarea
            value={form.technicalNotes ?? ''}
            onChange={(event) => updateField('technicalNotes', event.target.value)}
            placeholder="Nur dauerhafte technische Hinweise, keine Servicechronik"
          />
        </Field>
      </div>
    </FormDisclosure>
  );
}

/** One date of the dialog, stored as its calendar day. */
function EquipmentDateField({
  form,
  updateField,
  fieldErrors,
  name,
  id,
  label,
}: EquipmentFormFieldsProps &
  Pick<EquipmentFormController, 'fieldErrors'> & {
    name: EquipmentDateKey;
    id: string;
    label: string;
  }): ReactElement {
  return (
    <Field density="form" label={label} htmlFor={id} error={fieldErrors[name]}>
      <DatePicker
        value={parseIsoLocalDate(form[name] ?? '')}
        onChange={(value) => updateField(name, value ? toLocalDateString(value) : '')}
      />
    </Field>
  );
}

export function EquipmentWarrantyFields({
  form,
  updateField,
  fieldErrors,
  refusedDates,
}: EquipmentFormFieldsProps & Pick<EquipmentFormController, 'fieldErrors' | 'refusedDates'>): ReactElement {
  const fields = { form, updateField };
  const dates = { ...fields, fieldErrors };
  return (
    <FormDisclosure
      key={refusedDates}
      label="Installation, Inbetriebnahme und Gewährleistung"
      defaultOpen={refusedDates > 0}
    >
      <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">
        <FormPair>
          <EquipmentDateField
            {...dates}
            name="installationDate"
            id="equipment-installation-date"
            label="Installationsdatum"
          />
          <EquipmentDateField
            {...dates}
            name="commissioningDate"
            id="equipment-commissioning-date"
            label="Inbetriebnahme"
          />
        </FormPair>
        <FormPair>
          <EquipmentTextField
            {...fields}
            name="warrantyProvider"
            id="equipment-warranty-provider"
            label="Gewährleistungsgeber"
          />
          <EquipmentTextField
            {...fields}
            name="warrantyBasis"
            id="equipment-warranty-basis"
            label="Grundlage"
            placeholder="z. B. Vertrag oder Herstellerzusage"
          />
        </FormPair>
        <FormPair>
          <EquipmentDateField
            {...dates}
            name="warrantyStartDate"
            id="equipment-warranty-start"
            label="Beginn"
          />
          <EquipmentDateField {...dates} name="warrantyEndDate" id="equipment-warranty-end" label="Ende" />
        </FormPair>
      </div>
    </FormDisclosure>
  );
}

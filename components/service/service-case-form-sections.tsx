'use client';

import type { ReactElement } from 'react';

import { ClientSelectWithCreate } from '@/components/auftraege/shared/client-select-with-create';
import { FormPair, type EmbeddedFormState } from '@/components/shared/form-layout';
import { Checkbox } from '@/components/ui/checkbox';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  SERVICE_CASE_CHARGE_CONTEXTS,
  SERVICE_CASE_CHARGE_CONTEXT_LABELS,
  SERVICE_CASE_STATUSES,
  SERVICE_CASE_STATUS_LABELS,
  SERVICE_CASE_URGENCIES,
  SERVICE_CASE_URGENCY_LABELS,
} from '@/lib/service-cases/types';
import type { ServiceCaseFormController } from './use-service-case-form';

/** On phones the header description is only read aloud. Keep the notice in the scrolling body too. */
export function serviceCaseForm({
  description,
  fields,
  retryField,
  onSubmit,
  submit,
  error,
}: {
  description: string;
  fields: ReactElement;
  retryField: string;
  onSubmit: () => void;
  submit: Extract<EmbeddedFormState, { kind: 'ready' }>['submit'];
  error: string | null;
}): EmbeddedFormState {
  return {
    kind: 'ready',
    sections: [
      {
        fields: (
          <>
            <p aria-hidden="true" className="text-sm text-muted-foreground md:hidden">
              {description}
            </p>
            {fields}
          </>
        ),
      },
    ],
    onSubmit(event) {
      onSubmit();
      // Disabling a focused submit would leave focus on the dialog frame. Enter keeps its field.
      if (document.activeElement === event.currentTarget.querySelector('button[type="submit"]')) {
        const control = event.currentTarget.elements.namedItem(retryField);
        if (control instanceof HTMLElement) control.focus();
      }
    },
    submit,
    error,
  };
}

/** Similar case titles, addresses and revision labels can differ only at the end. */
export function renderServiceOption(option: SearchableSelectOption): ReactElement {
  return (
    <span className="min-w-0 flex-1 wrap-anywhere">
      <span className="block font-medium">{option.label}</span>
      {option.description && (
        <span className="block text-xs text-muted-foreground">{option.description}</span>
      )}
    </span>
  );
}

type ServiceCaseFieldsProps = {
  controller: ServiceCaseFormController;
  isUpdate: boolean;
};

/** Customer, site, contact and the customer's statement; only a new case records them. */
export function ServiceCaseIntakeFields({
  controller,
}: {
  controller: ServiceCaseFormController;
}): ReactElement {
  const { form, setForm, fieldErrors, clientOption, client } = controller;
  return (
    <>
      <FormPair>
        <Field density="form" label="Kunde" htmlFor="service-client" required error={fieldErrors.clientId}>
          <ClientSelectWithCreate
            selectedClient={client}
            value={form.clientId}
            onValueChange={(clientId) =>
              setForm((value) => ({ ...value, clientId, siteId: '', contactId: '', equipmentIds: [] }))
            }
          />
        </Field>
        <Field density="form" label="Einsatzort" htmlFor="service-site" required error={fieldErrors.siteId}>
          <SearchableSelect
            renderOption={renderServiceOption}
            value={form.siteId}
            onChange={(siteId) => setForm((value) => ({ ...value, siteId, equipmentIds: [] }))}
            options={(client?.sites ?? []).map((item) => ({
              value: item.id,
              label: item.name,
              description: item.address,
            }))}
            disabled={!form.clientId}
            loading={clientOption.loading}
            loadFailure={clientOption.loadFailure}
            placeholder="Einsatzort wählen"
            searchPlaceholder="Einsatzort suchen…"
            emptyMessage="Kein Einsatzort gefunden"
          />
        </Field>
      </FormPair>
      <Field density="form" label="Ansprechpartner (optional)" htmlFor="service-contact">
        <SearchableSelect
          renderOption={renderServiceOption}
          value={form.contactId}
          onChange={(contactId) => setForm((value) => ({ ...value, contactId }))}
          options={(client?.contacts ?? []).map((item) => ({
            value: item.id,
            label: item.name,
          }))}
          disabled={!form.clientId}
          loading={clientOption.loading}
          loadFailure={clientOption.loadFailure}
          placeholder="Kein Ansprechpartner"
          searchPlaceholder="Ansprechpartner suchen…"
          emptyMessage="Kein Ansprechpartner gefunden"
          allowNone
          noneLabel="Kein Ansprechpartner"
        />
      </Field>
      <Field
        density="form"
        label="Kundenaussage"
        htmlFor="service-statement"
        required
        error={fieldErrors.originalStatement}
      >
        <Textarea
          maxLength={5000}
          value={form.originalStatement}
          onChange={(event) => setForm((value) => ({ ...value, originalStatement: event.target.value }))}
          placeholder="Möglichst nah an der ursprünglichen Aussage erfassen"
        />
      </Field>
    </>
  );
}

type ServiceCaseFormFieldProps = Pick<ServiceCaseFormController, 'form' | 'setForm'>;

function ServiceCaseUrgencyField({ form, setForm }: ServiceCaseFormFieldProps): ReactElement {
  return (
    <Field density="form" label="Dringlichkeit" htmlFor="service-urgency">
      <Select
        value={form.urgency}
        onValueChange={(selected) => {
          const urgency = SERVICE_CASE_URGENCIES.find((candidate) => candidate === selected);
          if (urgency) setForm((value) => ({ ...value, urgency }));
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(SERVICE_CASE_URGENCY_LABELS).map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function ServiceCaseStatusField({ controller }: { controller: ServiceCaseFormController }): ReactElement {
  const { form, setForm, fieldErrors } = controller;
  return (
    <Field density="form" label="Status" htmlFor="service-status" error={fieldErrors.status}>
      <Select
        value={form.status}
        onValueChange={(selected) => {
          const status = SERVICE_CASE_STATUSES.find((candidate) => candidate === selected);
          if (status) setForm((value) => ({ ...value, status }));
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SERVICE_CASE_STATUSES.map((value) => (
            <SelectItem key={value} value={value}>
              {SERVICE_CASE_STATUS_LABELS[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function ServiceCaseChargeContextField({ form, setForm }: ServiceCaseFormFieldProps): ReactElement {
  return (
    <Field density="form" label="Vorläufiger Kostenkontext" htmlFor="service-charge">
      <Select
        value={form.chargeContext}
        onValueChange={(selected) => {
          const chargeContext = SERVICE_CASE_CHARGE_CONTEXTS.find((candidate) => candidate === selected);
          if (chargeContext) setForm((value) => ({ ...value, chargeContext }));
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SERVICE_CASE_CHARGE_CONTEXTS.map((value) => (
            <SelectItem key={value} value={value}>
              {SERVICE_CASE_CHARGE_CONTEXT_LABELS[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** Summary, urgency, status, charge context and the linked job. */
export function ServiceCaseTriageFields({ controller, isUpdate }: ServiceCaseFieldsProps): ReactElement {
  const { form, setForm, fieldErrors, jobSearch } = controller;
  return (
    <>
      <Field
        density="form"
        label="Kurzbeschreibung"
        htmlFor="service-summary"
        required
        error={fieldErrors.summary}
      >
        <Input
          maxLength={300}
          value={form.summary}
          onChange={(event) => setForm((value) => ({ ...value, summary: event.target.value }))}
        />
      </Field>
      <FormPair>
        <ServiceCaseUrgencyField form={form} setForm={setForm} />
        {isUpdate ? (
          <ServiceCaseStatusField controller={controller} />
        ) : (
          <ServiceCaseChargeContextField form={form} setForm={setForm} />
        )}
      </FormPair>
      {isUpdate && (
        <>
          <ServiceCaseChargeContextField form={form} setForm={setForm} />
          <Field
            density="form"
            label="Operativer Auftrag (optional)"
            htmlFor="service-job"
            error={fieldErrors.jobId}
          >
            <SearchableSelect
              renderOption={renderServiceOption}
              value={form.jobId}
              onChange={(jobId) => setForm((value) => ({ ...value, jobId }))}
              options={jobSearch.options}
              onSearchChange={jobSearch.onSearchChange}
              loading={jobSearch.loading}
              loadFailure={jobSearch.loadFailure}
              onLoadMore={jobSearch.onLoadMore}
              placeholder="Noch kein Auftrag"
              searchPlaceholder="Auftrag suchen…"
              emptyMessage="Kein passender Auftrag gefunden"
              allowNone
              noneLabel="Noch kein Auftrag"
            />
          </Field>
        </>
      )}
    </>
  );
}

/** Access notes, the internal assessment and the affected equipment of the site. */
export function ServiceCaseSiteFields({
  controller,
}: {
  controller: ServiceCaseFormController;
}): ReactElement {
  const { form, setForm, site, fieldErrors } = controller;
  return (
    <>
      <Field density="form" label="Zugang und Hinweise vor Ort" htmlFor="service-access">
        <Textarea
          maxLength={3000}
          value={form.accessInstructions}
          onChange={(event) =>
            setForm((value) => ({
              ...value,
              accessInstructions: event.target.value,
            }))
          }
          placeholder="Zum Beispiel Zugang, Ansprechpartner oder Sicherheitsbesonderheiten"
        />
      </Field>
      <Field density="form" label="Interne Einschätzung" htmlFor="service-triage">
        <Textarea
          maxLength={5000}
          value={form.triageNote}
          onChange={(event) => setForm((value) => ({ ...value, triageNote: event.target.value }))}
        />
      </Field>
      {site?.equipment.length ? (
        <fieldset className="min-w-0 space-y-2">
          <legend className="text-action font-medium">Betroffene Anlagen</legend>
          <ErrorText field id="service-equipment-error">
            {fieldErrors.equipmentIds}
          </ErrorText>
          {site.equipment.map((equipment, index) => (
            <label key={equipment.id} className="flex min-h-11 items-center gap-2 text-sm">
              <Checkbox
                id={index === 0 ? 'service-equipment' : undefined}
                aria-describedby={fieldErrors.equipmentIds ? 'service-equipment-error' : undefined}
                checked={form.equipmentIds.includes(equipment.id)}
                onCheckedChange={(checked) =>
                  setForm((value) => ({
                    ...value,
                    equipmentIds: checked
                      ? [...value.equipmentIds, equipment.id]
                      : value.equipmentIds.filter((id) => id !== equipment.id),
                  }))
                }
              />
              <span className="min-w-0 font-medium wrap-anywhere">
                {equipment.name}
                <span className="block text-xs font-normal text-muted-foreground">
                  {equipment.equipmentNumber}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      ) : null}
    </>
  );
}

/** The resolution note of a closing status and the reason of an edit. */
export function ServiceCaseClosingFields({ controller, isUpdate }: ServiceCaseFieldsProps): ReactElement {
  const { form, setForm, fieldErrors, terminal } = controller;
  return (
    <>
      {terminal && (
        <Field
          density="form"
          label="Abschlussbegründung"
          htmlFor="service-resolution"
          required
          error={fieldErrors.resolutionNote}
        >
          <Textarea
            maxLength={5000}
            value={form.resolutionNote}
            onChange={(event) =>
              setForm((value) => ({
                ...value,
                resolutionNote: event.target.value,
              }))
            }
          />
        </Field>
      )}
      {isUpdate && (
        <Field
          density="form"
          label="Grund der Änderung"
          htmlFor="service-reason"
          required
          error={fieldErrors.reason}
        >
          <Input
            maxLength={1000}
            value={form.reason}
            onChange={(event) => setForm((value) => ({ ...value, reason: event.target.value }))}
          />
        </Field>
      )}
    </>
  );
}

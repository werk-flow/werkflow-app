'use client';

import { MapPin } from 'lucide-react';
import type { ReactElement } from 'react';

import { ClientSelectWithCreate } from '@/components/auftraege/shared/client-select-with-create';
import { FormPair } from '@/components/shared/form-layout';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { SectionError } from '@/components/ui/section-error';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  MAINTENANCE_NEXT_DUE_BASES,
  MAINTENANCE_NEXT_DUE_BASIS_LABELS,
  type MaintenancePlanItem,
  type MaintenanceTemplateOption,
} from '@/lib/maintenance/types';
import type { ServiceCaseClientOption } from '@/lib/service-cases/types';
import { maintenanceFirstDueDateError } from '@/lib/maintenance/first-due-date';
import { getBusinessTodayIso, formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { MaintenanceContractPicker } from './maintenance-plan-contract-dialog';
import type { MaintenancePlanFormController } from './use-maintenance-plan-form';
import { parseIsoLocalDate } from '@/lib/utils';

type MaintenancePlanFieldsProps = Pick<MaintenancePlanFormController, 'form' | 'setForm' | 'fieldErrors'>;

type MaintenancePlanScopeFieldsProps = {
  controller: MaintenancePlanFormController;
  /** Null: the catalog read failed, and the template field shows the failure. */
  templates: MaintenanceTemplateOption[] | null;
  /** The plan a revision starts from; its customer and site stay fixed. */
  initial: MaintenancePlanItem | undefined;
};

function MaintenancePlanContractField({
  controller,
  isRevision,
}: {
  controller: MaintenancePlanFormController;
  isRevision: boolean;
}): ReactElement {
  const { form, setForm, fieldErrors, site } = controller;
  return (
    <Field
      density="form"
      label="Wartungsvertrag (optional)"
      htmlFor="maintenance-coverage"
      error={fieldErrors.maintenanceCoverageId}
    >
      <MaintenanceContractPicker
        clientId={form.clientId}
        siteId={form.siteId}
        contractId={form.maintenanceCoverageId}
        onChange={(maintenanceCoverageId) => setForm((value) => ({ ...value, maintenanceCoverageId }))}
        disabled={!site || isRevision}
      />
    </Field>
  );
}

/**
 * Customer, site, coverage and template: what the plan applies to. The
 * customer is searched on the server, the chosen customer's sites are read
 * when it is chosen, and the contracts of the chosen site or of all its customer's sites are searched on the
 * server; no list of the whole organization reaches the dialog.
 */
export function MaintenancePlanScopeFields({
  controller,
  templates,
  initial,
}: MaintenancePlanScopeFieldsProps): ReactElement {
  const { form, setForm, fieldErrors, clientOption } = controller;
  const client = clientOption.client;
  const isRevision = Boolean(initial);
  // New plans start at active sites; a revision keeps its site even when it was deactivated since.
  const siteOptions = (client?.sites ?? [])
    .filter((item) => item.isActive || item.id === form.siteId)
    .map((item) => ({ value: item.id, label: item.name, description: item.address }));
  return (
    <>
      <FormPair>
        <Field
          density="form"
          label="Kunde"
          htmlFor="maintenance-client"
          required
          error={fieldErrors.clientId}
        >
          <ClientSelectWithCreate
            selectedClient={initial ? { id: initial.clientId, name: initial.clientName } : null}
            value={form.clientId}
            onValueChange={(clientId) =>
              setForm((value) => ({
                ...value,
                clientId,
                siteId: '',
                maintenanceCoverageId: '',
                equipmentIds: [],
              }))
            }
            disabled={isRevision}
          />
        </Field>
        <Field
          density="form"
          label="Einsatzort"
          htmlFor="maintenance-site"
          required
          error={fieldErrors.siteId}
        >
          <SearchableSelect
            icon={MapPin}
            value={form.siteId}
            onChange={(siteId) =>
              setForm((value) => ({
                ...value,
                siteId,
                maintenanceCoverageId: '',
                equipmentIds: [],
              }))
            }
            options={siteOptions}
            disabled={!form.clientId || isRevision}
            loading={clientOption.loading}
            loadFailure={clientOption.loadFailure}
            placeholder="Einsatzort wählen"
            searchPlaceholder="Einsatzort suchen…"
            emptyMessage="Kein Einsatzort gefunden"
          />
        </Field>
      </FormPair>
      <MaintenancePlanContractField controller={controller} isRevision={isRevision} />
      <MaintenanceTemplateField controller={controller} templates={templates} />
    </>
  );
}

/** The published template; a failed catalog read shows in its place with its retry. */
function MaintenanceTemplateField({
  controller,
  templates,
}: Pick<MaintenancePlanScopeFieldsProps, 'controller' | 'templates'>): ReactElement {
  const { form, setForm, fieldErrors } = controller;
  return (
    <Field
      density="form"
      label="Veröffentlichte Arbeitsvorlage"
      htmlFor="maintenance-template"
      required
      error={fieldErrors.templateVersionId}
    >
      {templates ? (
        <SearchableSelect
          value={form.templateVersionId}
          onChange={(templateVersionId) => setForm((value) => ({ ...value, templateVersionId }))}
          options={templates.map((template) => ({
            value: template.versionId,
            label: `${template.name} · Version ${template.versionNumber}`,
          }))}
          placeholder="Arbeitsvorlage wählen"
          searchPlaceholder="Arbeitsvorlage suchen…"
          emptyMessage="Keine veröffentlichte Arbeitsvorlage gefunden"
        />
      ) : (
        <RegionLoadError title="Die Arbeitsvorlagen konnten nicht geladen werden" />
      )}
    </Field>
  );
}

type MaintenancePlanFormFieldsProps = Pick<MaintenancePlanFieldsProps, 'form' | 'setForm'>;

/** How many days before and after its date a due item may be done. */
function MaintenancePlanDueWindowFields({ form, setForm }: MaintenancePlanFormFieldsProps): ReactElement {
  return (
    <FormPair>
      <Field density="form" label="Frühestens (Tage vorher)" htmlFor="maintenance-window-before">
        <QuantityStepper
          id="maintenance-window-before"
          min={0}
          value={form.dueWindowBeforeDays}
          onChange={(dueWindowBeforeDays) => setForm((value) => ({ ...value, dueWindowBeforeDays }))}
          unitLabel="Tage"
        />
      </Field>
      <Field density="form" label="Spätestens (Tage danach)" htmlFor="maintenance-window-after">
        <QuantityStepper
          id="maintenance-window-after"
          min={0}
          value={form.dueWindowAfterDays}
          onChange={(dueWindowAfterDays) => setForm((value) => ({ ...value, dueWindowAfterDays }))}
          unitLabel="Tage"
        />
      </Field>
    </FormPair>
  );
}

function MaintenancePlanNextDueBasisField({ form, setForm }: MaintenancePlanFormFieldsProps): ReactElement {
  return (
    <Field density="form" label="Nächste Fälligkeit berechnen" htmlFor="maintenance-basis">
      <Select
        value={form.nextDueBasis}
        onValueChange={(value) => {
          const nextDueBasis = MAINTENANCE_NEXT_DUE_BASES.find((basis) => basis === value);
          if (nextDueBasis) setForm((current) => ({ ...current, nextDueBasis }));
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MAINTENANCE_NEXT_DUE_BASES.map((basis) => (
            <SelectItem key={basis} value={basis}>
              {MAINTENANCE_NEXT_DUE_BASIS_LABELS[basis]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** Validity, first due date, interval, duration, due window and the next-due basis. */
export function MaintenancePlanScheduleFields({
  form,
  setForm,
  fieldErrors,
}: MaintenancePlanFieldsProps): ReactElement {
  return (
    <>
      <FormPair>
        <Field
          density="form"
          label="Gültig ab"
          htmlFor="maintenance-effective"
          required
          error={fieldErrors.effectiveFromDate}
        >
          <DatePicker
            ariaLabel="Gültig ab"
            value={parseIsoLocalDate(form.effectiveFromDate)}
            onChange={(date) =>
              setForm((value) => ({
                ...value,
                effectiveFromDate: date ? formatBerlinLocalDate(date) : '',
              }))
            }
          />
        </Field>
        <Field
          density="form"
          label="Erste Fälligkeit"
          htmlFor="maintenance-first-due"
          required
          error={
            fieldErrors.firstDueDate ?? maintenanceFirstDueDateError(form.firstDueDate, getBusinessTodayIso())
          }
        >
          <DatePicker
            ariaLabel="Erste Fälligkeit"
            value={parseIsoLocalDate(form.firstDueDate)}
            onChange={(date) =>
              setForm((value) => ({
                ...value,
                firstDueDate: date ? formatBerlinLocalDate(date) : '',
              }))
            }
          />
        </Field>
      </FormPair>
      <FormPair>
        <Field density="form" label="Intervall in Monaten" htmlFor="maintenance-interval">
          <QuantityStepper
            id="maintenance-interval"
            min={1}
            value={form.intervalMonths}
            onChange={(intervalMonths) => setForm((value) => ({ ...value, intervalMonths }))}
          />
        </Field>
        <Field density="form" label="Geplante Dauer in Minuten" htmlFor="maintenance-duration">
          <QuantityStepper
            id="maintenance-duration"
            min={15}
            step={15}
            value={form.plannedDurationMinutes}
            onChange={(plannedDurationMinutes) => setForm((value) => ({ ...value, plannedDurationMinutes }))}
            unitLabel="Min."
          />
        </Field>
      </FormPair>
      <MaintenancePlanDueWindowFields form={form} setForm={setForm} />
      <MaintenancePlanNextDueBasisField form={form} setForm={setForm} />
    </>
  );
}

/** The site has nothing to tick, so a refused save repeats this way out as the error and focuses it. */
function MissingEquipmentHint({
  refused,
  isRevision,
  siteIsActive,
}: {
  refused: boolean;
  isRevision: boolean;
  siteIsActive: boolean;
}) {
  const wayOut = !siteIsActive
    ? 'Stelle zuerst den Einsatzort wieder her und erfasse dann eine Anlage.'
    : isRevision
      ? 'Erfasse zuerst eine Anlage.'
      : 'Wähle einen anderen Einsatzort oder erfasse zuerst eine Anlage.';
  const hint = `An diesem Einsatzort ist noch keine aktive Anlage erfasst. ${wayOut}`;
  return (
    <div id="maintenance-equipment" tabIndex={-1}>
      {refused ? (
        <ErrorText field className="mt-0">
          {hint}
        </ErrorText>
      ) : (
        <p role="status" className="text-sm text-warning-text">
          {hint}
        </p>
      )}
    </div>
  );
}

/** The equipment of the chosen site that the plan covers. */
export function MaintenancePlanEquipmentFieldset({
  site,
  clientOption,
  form,
  setForm,
  fieldErrors,
  isRevision,
}: MaintenancePlanFieldsProps & {
  isRevision: boolean;
  site: ServiceCaseClientOption['sites'][number] | undefined;
  clientOption: MaintenancePlanFormController['clientOption'];
}): ReactElement | null {
  // A revision's site select is locked, so the retry stands here. A refusal keeps its place meanwhile.
  if (form.siteId && !site && (clientOption.loading || clientOption.loadFailure)) {
    return (
      <div id="maintenance-equipment" tabIndex={-1} className="space-y-2">
        <ErrorText field>{fieldErrors.equipmentIds}</ErrorText>
        {clientOption.loadFailure ? (
          <SectionError failure={clientOption.loadFailure} />
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            Anlagen werden geladen…
          </p>
        )}
      </div>
    );
  }
  return site?.equipment.length ? (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-action font-medium">Anlagen im Wartungsumfang</legend>
      <ErrorText field id="maintenance-equipment-error">
        {fieldErrors.equipmentIds}
      </ErrorText>
      {site.equipment.map((equipment, index) => (
        <label key={equipment.id} className="flex min-h-11 items-center gap-2.5 text-action">
          <Checkbox
            id={index === 0 ? 'maintenance-equipment' : undefined}
            aria-invalid={Boolean(fieldErrors.equipmentIds)}
            aria-describedby={fieldErrors.equipmentIds ? 'maintenance-equipment-error' : undefined}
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
  ) : site ? (
    <MissingEquipmentHint
      refused={Boolean(fieldErrors.equipmentIds)}
      isRevision={isRevision}
      siteIsActive={site.isActive}
    />
  ) : null;
}

/** Execution notes, overlap reason, and the revision reason or the start status. */
export function MaintenancePlanNotesFields({
  form,
  setForm,
  fieldErrors,
  isRevision,
}: MaintenancePlanFieldsProps & { isRevision: boolean }): ReactElement {
  return (
    <>
      <Field density="form" label="Hinweise für die Ausführung" htmlFor="maintenance-instructions">
        <Textarea
          maxLength={10000}
          value={form.operationalInstructions}
          onChange={(event) =>
            setForm((value) => ({
              ...value,
              operationalInstructions: event.target.value,
            }))
          }
          placeholder="Zugang, Prüfhinweise oder Besonderheiten für den Einsatz"
        />
      </Field>
      <Field
        density="form"
        label="Begründung bei Überschneidung (falls erforderlich)"
        error={fieldErrors.overlapReason}
        htmlFor="maintenance-overlap"
      >
        <Textarea
          maxLength={1000}
          value={form.overlapReason}
          onChange={(event) =>
            setForm((value) => ({
              ...value,
              overlapReason: event.target.value,
            }))
          }
          placeholder="Warum darf dieselbe Anlage in mehreren laufenden Plänen enthalten sein?"
        />
      </Field>
      {isRevision ? (
        <Field
          density="form"
          label="Grund der neuen Revision"
          htmlFor="maintenance-reason"
          required
          error={fieldErrors.reason}
        >
          <Input
            maxLength={1000}
            value={form.reason}
            onChange={(event) => setForm((value) => ({ ...value, reason: event.target.value }))}
          />
        </Field>
      ) : (
        <Field density="form" label="Startstatus" htmlFor="maintenance-status">
          <Select
            value={form.status}
            onValueChange={(status) => {
              if (status === 'active' || status === 'draft') setForm((value) => ({ ...value, status }));
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Aktiv – Fälligkeiten jetzt erzeugen</SelectItem>
              <SelectItem value="draft">Entwurf – noch keine Fälligkeiten</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      )}
    </>
  );
}

'use client';

import { DatePicker } from '@/components/ui/date-picker';
import { DateTimeField } from '@/components/ui/date-time-field';
import { Field } from '@/components/ui/field';
import { FileInput } from '@/components/ui/file-input';
import { Input } from '@/components/ui/input';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import { addLocalDays, getBusinessTodayIso } from '@werkflow/domain/berlin';
import { mayManageAccessClass } from '@/lib/personnel/lifecycle';
import { toLocalDateString } from '@/lib/utils';

import {
  ACCESS_CLASS_OPTIONS,
  accessStepOptions,
  employmentStepOptions,
  isScheduledAccessTransition,
  type LifecycleStepOption,
} from './personnel-lifecycle-options';
import { PersonnelLifecycleOpenWorkNote } from './personnel-lifecycle-handover';
import { clearFieldErrors } from './personnel-lifecycle-form';
import type { PersonnelLifecycleDocuments } from './use-personnel-lifecycle-documents';
import type { PersonnelLifecycleTransitions } from './use-personnel-lifecycle-transitions';
import type { PersonnelLifecycleController } from './use-personnel-lifecycle-view';

// The dialogs themselves stay in PersonnelLifecycleSection, which owns their
// title and submit; these components render the fields.

/** A choice with its whole explanation, which the picker's own option cuts to one line. */
function DescribedOption({ label, description }: SearchableSelectOption) {
  return (
    <div className="min-w-0 flex-1">
      <p className="font-medium">{label}</p>
      <p className="text-xs text-muted-foreground">{description}</p>
    </div>
  );
}

type StepFieldProps<Kind extends string> = {
  id: string;
  options: LifecycleStepOption<Kind>[];
  value: Kind | undefined;
  onChange: (value: Kind) => void;
  error: string | undefined;
  disabled: boolean;
};

/**
 * The step choice of a transition dialog: only the steps that fit the current
 * state, each with its effect sentence in full, and the chosen step's effect
 * under the field.
 */
function LifecycleStepField<Kind extends string>({
  id,
  options,
  value,
  onChange,
  error,
  disabled,
}: StepFieldProps<Kind>) {
  const chosen = options.find((option) => option.value === value);
  return (
    <Field
      density="form"
      label="Übergang"
      htmlFor={id}
      required
      error={error}
      description={chosen?.description}
    >
      <SearchableSelect
        options={options}
        value={value ?? ''}
        onChange={(next) => {
          const nextOption = options.find((option) => option.value === next);
          if (nextOption) onChange(nextOption.value);
        }}
        searchPlaceholder="Übergang suchen…"
        disabled={disabled}
        renderOption={DescribedOption}
      />
    </Field>
  );
}

type PersonnelLifecycleTransitionFieldsProps = {
  lifecycle: PersonnelLifecycleController;
  transitions: PersonnelLifecycleTransitions;
};

function TransitionReasonField({
  id,
  lifecycle,
  transitions,
}: PersonnelLifecycleTransitionFieldsProps & { id: 'access-reason' | 'employment-reason' }) {
  return (
    <Field density="form" label="Grund" htmlFor={id} required error={lifecycle.fieldErrors[id]}>
      <Textarea
        value={transitions.reason}
        onChange={(event) => {
          clearFieldErrors(lifecycle, id);
          transitions.setReason(event.target.value);
        }}
        disabled={lifecycle.isPending}
      />
    </Field>
  );
}

export function PersonnelLifecycleAccessFields({
  lifecycle,
  transitions,
}: PersonnelLifecycleTransitionFieldsProps) {
  const { data, isPending, fieldErrors, setError } = lifecycle;
  const { accessKind, setAccessKind, accessAt, setAccessAt, setAccessOpen } = transitions;

  return (
    <>
      <LifecycleStepField
        id="access-transition-kind"
        options={accessStepOptions(data.steps.access)}
        value={accessKind}
        onChange={(kind) => {
          setError(null);
          clearFieldErrors(lifecycle, 'access-transition-kind');
          setAccessKind(kind);
        }}
        error={fieldErrors['access-transition-kind']}
        disabled={isPending}
      />
      {accessKind && isScheduledAccessTransition(accessKind) && (
        <Field
          density="form"
          label="Zeitpunkt"
          htmlFor="access-transition-date"
          required
          error={fieldErrors['access-transition-date']}
        >
          <DateTimeField
            idPrefix="access-transition"
            value={accessAt}
            onChange={(next) => {
              setError(null);
              clearFieldErrors(lifecycle, 'access-transition-date');
              setAccessAt(next);
            }}
            disabled={isPending}
          />
        </Field>
      )}
      <TransitionReasonField id="access-reason" lifecycle={lifecycle} transitions={transitions} />
      {accessKind === 'end_access' ? (
        <PersonnelLifecycleOpenWorkNote
          openWork={data.transitionInventory.openWork}
          disabled={isPending}
          onHandover={() => {
            // The dialog closes for the handover; its typed reason stays.
            setAccessOpen(false);
            transitions.openHandover(getBusinessTodayIso());
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Whether an employment transition leads away from the work, and the first
 * day it takes the person away: after the exit date, or the inactive date.
 * Recorded notice has no such day yet; the handover then starts from the
 * stored exit, or today.
 */
function transitionAway(
  kind: PersonnelLifecycleTransitions['employmentKind'],
  date: Date | undefined,
): { from: string | undefined } | null {
  const day = date ? toLocalDateString(date) : undefined;
  if (kind === 'exit' || kind === 'plan_exit') return { from: day ? addLocalDays(day, 1) : undefined };
  if (kind === 'mark_inactive') return { from: day };
  if (kind === 'record_notice') return { from: undefined };
  return null;
}

export function PersonnelLifecycleEmploymentFields({
  lifecycle,
  transitions,
}: PersonnelLifecycleTransitionFieldsProps) {
  const { data, isPending, fieldErrors, setError } = lifecycle;
  const { employmentKind, setEmploymentKind, employmentDate, setEmploymentDate, setEmploymentOpen } =
    transitions;
  const away = transitionAway(employmentKind, employmentDate);

  return (
    <>
      <LifecycleStepField
        id="employment-transition-kind"
        options={employmentStepOptions(data.steps.employment, data.steps.exitIsPast)}
        value={employmentKind}
        onChange={(kind) => {
          setError(null);
          // Which dates a step takes depends on the step; a missing date stays missing.
          clearFieldErrors(
            lifecycle,
            'employment-transition-kind',
            ...(employmentDate ? ['employment-date'] : []),
          );
          setEmploymentKind(kind);
        }}
        error={fieldErrors['employment-transition-kind']}
        disabled={isPending}
      />
      <Field
        density="form"
        label="Wirksam am"
        htmlFor="employment-date"
        required
        error={fieldErrors['employment-date']}
      >
        <DatePicker
          value={employmentDate}
          onChange={(date) => {
            setError(null);
            clearFieldErrors(lifecycle, 'employment-date');
            setEmploymentDate(date);
          }}
          disabled={isPending}
          ariaLabel="Wirksam am"
        />
      </Field>
      <TransitionReasonField id="employment-reason" lifecycle={lifecycle} transitions={transitions} />
      {away ? (
        <PersonnelLifecycleOpenWorkNote
          openWork={data.transitionInventory.openWork}
          disabled={isPending}
          onHandover={() => {
            setEmploymentOpen(false);
            transitions.openHandover(away.from);
          }}
        />
      ) : null}
    </>
  );
}

type PersonnelLifecycleUploadFieldsProps = {
  lifecycle: PersonnelLifecycleController;
  documents: PersonnelLifecycleDocuments;
  canAdministerAccess: boolean;
};

export function PersonnelLifecycleUploadFields({
  lifecycle,
  documents,
  canAdministerAccess,
}: PersonnelLifecycleUploadFieldsProps) {
  const { isPending, fieldErrors, setError } = lifecycle;
  const { file, setFile, documentType, setDocumentType, accessClass, setAccessClass } = documents;
  const accessClasses = ACCESS_CLASS_OPTIONS.filter((option) =>
    mayManageAccessClass(option.value, canAdministerAccess),
  );
  // One class is no choice: the chosen one stands as a value that says who may open the file.
  const fixedClass =
    accessClasses.length === 1 ? ACCESS_CLASS_OPTIONS.find(({ value }) => value === accessClass) : undefined;

  return (
    <>
      <Field
        density="form"
        label="Datei"
        htmlFor="personnel-file"
        required
        error={fieldErrors['personnel-file']}
      >
        <FileInput
          buttonLabel="Datei auswählen"
          fileName={file?.name ?? null}
          onSelect={(next) => {
            setError(null);
            clearFieldErrors(lifecycle, 'personnel-file');
            setFile(next);
          }}
          disabled={isPending}
        />
      </Field>
      <Field
        density="form"
        label="Dokumentart"
        htmlFor="document-type"
        required
        error={fieldErrors['document-type']}
      >
        <Input
          value={documentType}
          onChange={(event) => {
            clearFieldErrors(lifecycle, 'document-type');
            setDocumentType(event.target.value);
          }}
          placeholder="z. B. Arbeitsvertrag"
          disabled={isPending}
        />
      </Field>
      <Field
        density="form"
        label="Zugriffsklasse"
        htmlFor="personnel-document-access-class"
        description={fixedClass?.description}
      >
        <SearchableSelect
          options={accessClasses}
          value={accessClass}
          onChange={(value) => {
            const nextClass = accessClasses.find((option) => option.value === value);
            if (!nextClass) return;
            setError(null);
            setAccessClass(nextClass.value);
          }}
          searchPlaceholder="Zugriffsklasse suchen…"
          disabled={isPending}
          readOnly={fixedClass !== undefined}
          readOnlyLabel={fixedClass?.label}
          renderOption={DescribedOption}
        />
      </Field>
      <p className="text-xs text-muted-foreground">
        Eine Empfangsbestätigung dokumentiert nur den Erhalt einer konkreten Version. Sie ist keine
        elektronische Unterschrift.
      </p>
    </>
  );
}

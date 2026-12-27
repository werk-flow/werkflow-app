'use client';

import { useMemo } from 'react';
import { TriangleAlert } from 'lucide-react';

import type { ResponsibilityDialogProps } from '@/components/settings/responsibility-settings';
import { ResponsibilityFields } from '@/components/settings/personnel-settings-parts';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-pair';
import { delegationPeriodText } from '@/lib/responsibilities/delegation-window';
import { substituteOptionDescription } from '@/lib/responsibilities/substitute-absence';
import { useResponsibilityDelegationForm } from '@/components/settings/use-responsibility-delegation-form';
import { useSubstituteAbsences } from '@/components/settings/use-substitute-absences';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import type { ResponsibilitySettingsData } from '@/lib/responsibilities/server';
import {
  formatResponsibilityPersonName,
  RESPONSIBILITY_LABELS,
  type OrganizationResponsibility,
  type ResponsibilityPerson,
} from '@/lib/responsibilities/types';
import { toLocalDateString } from '@/lib/utils';

function isoToDate(value: string): Date | undefined {
  if (!value) return undefined;
  return new Date(`${value}T12:00:00`);
}

export function DelegationDialog({
  data,
  stale,
  responsibility,
  open,
  onOpenChange,
}: ResponsibilityDialogProps) {
  const substituteAbsences = useSubstituteAbsences(open);
  const withAbsences = useMemo(() => ({ ...data, substituteAbsences }), [data, substituteAbsences]);
  const form = useResponsibilityDelegationForm({ data: withAbsences, responsibility, onOpenChange });
  const { substituteAbsent } = form;
  return (
    <DialogLayout
      open={open}
      onOpenChange={form.handleOpenChange}
      size="form"
      title={`Vertretung für ${RESPONSIBILITY_LABELS[responsibility]}`}
      description="Die verantwortliche Person behält ihre Freigabe. Die Vertretung erhält sie nur im gewählten Zeitraum."
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [
            {
              fields: (
                <ResponsibilityFields stale={stale}>
                  <DelegationPeopleFields data={withAbsences} responsibility={responsibility} form={form} />
                  <DelegationPeriodFields responsibility={responsibility} form={form} />
                  <DelegationNoteField responsibility={responsibility} form={form} />
                </ResponsibilityFields>
              ),
            },
          ],
          onSubmit: (event) => void form.handleSave(event),
          submit: {
            disabled: stale.stale,
            label: substituteAbsent ? 'Trotzdem speichern' : 'Vertretung speichern',
            requiresSeparateClick: substituteAbsent,
            pending: form.isSaving,
          },
          feedback:
            substituteAbsent && form.substitute ? (
              <AbsentSubstituteWarning name={formatResponsibilityPersonName(form.substitute)} />
            ) : null,
          error: form.saveError,
        },
      }}
    />
  );
}

type DelegationForm = ReturnType<typeof useResponsibilityDelegationForm>;

/** A chosen person keeps their name in the field, also when the list no longer offers them. */
const withChosen = (people: ResponsibilityPerson[], chosen: ResponsibilityPerson | null) =>
  chosen && !people.some((person) => person.employeeRecordId === chosen.employeeRecordId)
    ? [...people, chosen]
    : people;

function DelegationPeopleFields({
  data,
  responsibility,
  form,
}: {
  data: ResponsibilitySettingsData;
  responsibility: OrganizationResponsibility;
  form: DelegationForm;
}) {
  const {
    baseHolders,
    delegator,
    substitute,
    validFrom,
    validUntil,
    personErrors,
    selectDelegator,
    selectSubstitute,
  } = form;
  return (
    <FormPair>
      <Field
        density="form"
        label="Verantwortliche Person"
        htmlFor={`${responsibility}-delegator`}
        required
        error={personErrors.delegator}
      >
        <SearchableSelect
          options={withChosen(baseHolders, delegator).map((person) => ({
            value: person.employeeRecordId,
            label: formatResponsibilityPersonName(person),
          }))}
          value={delegator?.employeeRecordId ?? ''}
          onChange={selectDelegator}
          placeholder="Person wählen"
          searchPlaceholder="Person suchen …"
          emptyMessage="Keine Person gefunden"
        />
      </Field>
      <Field
        density="form"
        label="Vertretung"
        htmlFor={`${responsibility}-substitute`}
        required
        error={personErrors.substitute}
      >
        <SearchableSelect
          options={withChosen(
            data.people.filter((person) => person.employeeRecordId !== delegator?.employeeRecordId),
            substitute,
          ).map((person) => ({
            value: person.employeeRecordId,
            label: formatResponsibilityPersonName(person),
            description: substituteOptionDescription(person, data.substituteAbsences, validFrom, validUntil),
          }))}
          value={substitute?.employeeRecordId ?? ''}
          onChange={selectSubstitute}
          placeholder="Vertretung wählen"
          searchPlaceholder="Person suchen …"
          emptyMessage="Keine Person gefunden"
        />
      </Field>
    </FormPair>
  );
}

function DelegationPeriodFields({
  responsibility,
  form,
}: {
  responsibility: OrganizationResponsibility;
  form: DelegationForm;
}) {
  const { validFrom, validUntil, dateRangeError, change } = form;
  return (
    <>
      <FormPair>
        <Field density="form" label="Gültig ab" htmlFor={`${responsibility}-valid-from`} required>
          <DatePicker
            ariaLabel="Gültig ab"
            value={isoToDate(validFrom)}
            onChange={(date) => date && change({ validFrom: toLocalDateString(date) })}
          />
        </Field>
        <Field
          density="form"
          label="Gültig bis"
          htmlFor={`${responsibility}-valid-until`}
          required
          error={dateRangeError}
        >
          <DatePicker
            ariaLabel="Gültig bis"
            value={isoToDate(validUntil)}
            onChange={(date) => date && change({ validUntil: toLocalDateString(date) })}
          />
        </Field>
      </FormPair>
      {form.canSave ? (
        <p className="text-action text-muted-foreground wrap-anywhere">
          Die Vertretung gilt {delegationPeriodText(validFrom, validUntil)}. Ab dem Folgetag endet der Zugriff
          automatisch.
        </p>
      ) : null}
    </>
  );
}

function DelegationNoteField({
  responsibility,
  form,
}: {
  responsibility: OrganizationResponsibility;
  form: DelegationForm;
}) {
  return (
    <Field density="form" label="Hinweis (optional)" htmlFor={`${responsibility}-delegation-note`}>
      <Textarea
        value={form.note}
        onChange={(event) => form.change({ note: event.target.value })}
        placeholder="Zum Beispiel: Urlaubsvertretung"
        maxLength={500}
      />
    </Field>
  );
}

function AbsentSubstituteWarning({ name }: { name: string }) {
  return (
    <div
      role="status"
      data-testid="absent-substitute-warning"
      className="rounded-md border border-warning-line bg-warning-soft p-3 text-sm text-warning-soft-foreground"
    >
      <p className="flex items-start gap-2 font-medium">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" />
        <span>{name} ist im ganzen Zeitraum abwesend</span>
      </p>
      <p className="mt-1">
        Freigaben bleiben dann liegen, bis die verantwortliche Person zurück ist. Wähle eine andere Vertretung
        oder speichere trotzdem.
      </p>
    </div>
  );
}

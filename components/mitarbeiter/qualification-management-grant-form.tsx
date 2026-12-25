'use client';

import { FormGroupBody, FormPair } from '@/components/shared/form-body';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  EVIDENCE_STATES,
  getCapabilityKindLabel,
  type QualificationWorkspace,
} from '@/lib/qualifications/types';
import { toLocalDateString, parseIsoLocalDate } from '@/lib/utils';

import type { QualificationManagementGrantFormState } from './use-qualification-management-grant-form';

/** How the picker names a term. */
export function getCapabilityLabel({ name, kind }: QualificationWorkspace['capabilities'][number]): string {
  return `${name} · ${getCapabilityKindLabel(kind)}`;
}

type QualificationManagementSelectOptions = { value: string; label: string }[];

type QualificationManagementGrantFormProps = {
  form: QualificationManagementGrantFormState;
  employeeOptions: QualificationManagementSelectOptions;
  capabilityOptions: QualificationManagementSelectOptions;
  saving: boolean;
  anyBusy: boolean;
};

export function QualificationManagementGrantForm({
  form,
  employeeOptions,
  capabilityOptions,
  saving,
  anyBusy,
}: QualificationManagementGrantFormProps) {
  const {
    operationalNote,
    setOperationalNote,
    supersedesId,
    editingRecordId,
    grantError,
    selectedDefinition,
    isRecordIdentityLocked,
    resetGrantForm,
    saveGrant,
  } = form;

  return (
    <FormGroupBody
      id="qualification-grant"
      title="Eintrag zuordnen"
      description="„Bestätigt“ ist eine interne Prüfung und keine rechtliche Aussage. Nachweise werden in diesem Schritt nur als Status geführt."
      // The page's own action is the filled one.
      primary={false}
      state={{
        kind: 'ready',
        sections: [
          {
            fields: (
              <>
                <QualificationManagementGrantIdentityFields
                  form={form}
                  employeeOptions={employeeOptions}
                  capabilityOptions={capabilityOptions}
                />
                <QualificationManagementGrantDateFields form={form} />
                {selectedDefinition?.kind === 'certification' && (
                  <QualificationManagementCertificationFields form={form} />
                )}
                <Field
                  density="form"
                  label="Operativer Hinweis (optional)"
                  htmlFor="qualification-operational-note"
                >
                  <Textarea
                    value={operationalNote}
                    onChange={(event) => setOperationalNote(event.target.value)}
                    maxLength={1000}
                    placeholder="Nur Hinweise für die interne Planung"
                  />
                </Field>
              </>
            ),
          },
        ],
        onSubmit: () => void saveGrant(),
        // One change of the tab runs at a time, so any other one only disables the button.
        submit: {
          label: editingRecordId
            ? 'Änderungen speichern'
            : supersedesId
              ? 'Erneuerung speichern'
              : 'Eintrag speichern',
          pending: saving,
          disabled: anyBusy,
        },
        ...(isRecordIdentityLocked && { secondary: { label: 'Abbrechen', onClick: resetGrantForm } }),
        feedback: supersedesId && (
          <p className="text-sm text-muted-foreground">
            Erneuerung eines bestehenden Zertifizierungseintrags.
          </p>
        ),
        error: grantError,
      }}
    />
  );
}

function QualificationManagementGrantIdentityFields({
  form,
  employeeOptions,
  capabilityOptions,
}: Pick<QualificationManagementGrantFormProps, 'form' | 'employeeOptions' | 'capabilityOptions'>) {
  const {
    employeeRecordId,
    setEmployeeRecordId,
    capabilityId,
    setCapabilityId,
    grantFieldErrors,
    isRecordIdentityLocked,
    selectedDefinition,
  } = form;
  // An entry can belong to an archived term, which no new entry can take.
  const shownCapabilities =
    isRecordIdentityLocked && selectedDefinition
      ? [{ value: selectedDefinition.id, label: getCapabilityLabel(selectedDefinition) }]
      : capabilityOptions;

  return (
    <FormPair>
      <Field
        density="form"
        label="Mitarbeiter"
        htmlFor="qualification-employee"
        required
        error={employeeRecordId ? undefined : grantFieldErrors.employee}
      >
        <SearchableSelect
          ariaLabel="Mitarbeiter für Qualifikation"
          options={employeeOptions}
          value={employeeRecordId}
          onChange={setEmployeeRecordId}
          disabled={isRecordIdentityLocked}
          placeholder="Mitarbeiter auswählen"
          searchPlaceholder="Mitarbeiter suchen …"
          emptyMessage="Kein Mitarbeiter gefunden"
        />
      </Field>
      <Field
        density="form"
        label="Fähigkeit oder Zertifizierung"
        htmlFor="qualification-capability"
        required
        error={capabilityId ? undefined : grantFieldErrors.capability}
      >
        <SearchableSelect
          ariaLabel="Qualifikation auswählen"
          options={shownCapabilities}
          value={capabilityId}
          onChange={setCapabilityId}
          disabled={isRecordIdentityLocked}
          placeholder="Begriff auswählen"
          searchPlaceholder="Begriff suchen …"
          emptyMessage="Kein Begriff gefunden"
        />
      </Field>
    </FormPair>
  );
}

function QualificationManagementGrantDateFields({ form }: { form: QualificationManagementGrantFormState }) {
  const { validFrom, setValidFrom, validUntil, setValidUntil, grantFieldErrors, dateFieldsKey } = form;

  return (
    <FormPair>
      <Field
        density="form"
        label="Gültig ab"
        htmlFor="qualification-valid-from"
        required
        error={validFrom ? undefined : grantFieldErrors.validFrom}
      >
        <DatePicker
          key={dateFieldsKey}
          ariaLabel="Qualifikation gültig ab"
          value={parseIsoLocalDate(validFrom)}
          onChange={(date) => setValidFrom(date ? toLocalDateString(date) : '')}
        />
      </Field>
      <Field
        density="form"
        label="Gültig bis (optional)"
        htmlFor="qualification-valid-until"
        error={validUntil && validUntil < validFrom ? grantFieldErrors.validUntil : undefined}
      >
        <DatePicker
          key={dateFieldsKey}
          ariaLabel="Qualifikation gültig bis"
          value={parseIsoLocalDate(validUntil)}
          onChange={(date) => setValidUntil(date ? toLocalDateString(date) : '')}
        />
      </Field>
    </FormPair>
  );
}

function QualificationManagementCertificationFields({
  form,
}: {
  form: QualificationManagementGrantFormState;
}) {
  const {
    issuer,
    setIssuer,
    renewalDueDate,
    setRenewalDueDate,
    evidenceState,
    setEvidenceState,
    confirmed,
    setConfirmed,
    dateFieldsKey,
  } = form;

  return (
    <>
      <FormPair>
        <Field density="form" label="Ausstellende Stelle" htmlFor="qualification-issuer">
          <Input value={issuer} onChange={(event) => setIssuer(event.target.value)} />
        </Field>
        <Field density="form" label="Erneuerung vorgesehen (optional)" htmlFor="qualification-renewal-date">
          <DatePicker
            key={dateFieldsKey}
            ariaLabel="Erneuerung vorgesehen"
            value={parseIsoLocalDate(renewalDueDate)}
            onChange={(date) => setRenewalDueDate(date ? toLocalDateString(date) : '')}
          />
        </Field>
      </FormPair>
      <FormPair>
        <Field density="form" label="Nachweisstatus" htmlFor="qualification-evidence-state">
          <Select
            value={evidenceState}
            onValueChange={(value) => {
              const match = EVIDENCE_STATES.find((candidate) => candidate === value);
              if (match) setEvidenceState(match);
            }}
          >
            <SelectTrigger aria-label="Nachweisstatus">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="not_required">Nicht erforderlich</SelectItem>
              <SelectItem value="pending">Ausstehend</SelectItem>
              <SelectItem value="received">Erhalten</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <></>
      </FormPair>
      <label className="flex w-fit items-center gap-2 text-sm">
        <Checkbox
          id="qualification-confirmed"
          checked={confirmed}
          onCheckedChange={(value) => setConfirmed(value === true)}
        />
        Intern bestätigt
      </label>
    </>
  );
}

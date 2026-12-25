'use client';

import { useState } from 'react';
import { useBanner } from '@/components/ui/banner';
import type { useBusyIds } from '@/hooks/use-busy-id';
import type { useOptimisticList } from '@/hooks/use-optimistic-list';
import { addEmployeeCapability, updateEmployeeCapability } from '@/lib/qualifications/actions';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import type {
  EmployeeCapabilityRecord,
  EvidenceState,
  QualificationWorkspace,
} from '@/lib/qualifications/types';
import { describeFailure } from '@werkflow/copy/action-messages';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { useRenewedDateFields } from './use-renewed-date-fields';

export type QualificationManagementRecordListState = ReturnType<
  typeof useOptimisticList<EmployeeCapabilityRecord>
>;
export type QualificationManagementGrantFormState = ReturnType<typeof useQualificationManagementGrantForm>;

function useQualificationManagementGrantFields() {
  const [employeeRecordId, setEmployeeRecordId] = useState('');
  const [capabilityId, setCapabilityId] = useState('');
  const [validFrom, setValidFrom] = useState(getBusinessTodayIso());
  const [validUntil, setValidUntil] = useState('');
  const [issuer, setIssuer] = useState('');
  const [renewalDueDate, setRenewalDueDate] = useState('');
  const [operationalNote, setOperationalNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [evidenceState, setEvidenceState] = useState<EvidenceState>('not_required');
  const [supersedesId, setSupersedesId] = useState<string | null>(null);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [grantError, setGrantError] = useState<string | null>(null);
  const [grantFieldErrors, setGrantFieldErrors] = useState<{
    employee?: string | undefined;
    capability?: string | undefined;
    validFrom?: string | undefined;
    validUntil?: string | undefined;
  }>({});

  const { dateFieldsKey, renewDateFields } = useRenewedDateFields();

  const resetGrantForm = () => {
    renewDateFields();
    setEmployeeRecordId('');
    setCapabilityId('');
    setValidFrom(getBusinessTodayIso());
    setValidUntil('');
    setIssuer('');
    setRenewalDueDate('');
    setOperationalNote('');
    setConfirmed(false);
    setEvidenceState('not_required');
    setSupersedesId(null);
    setEditingRecordId(null);
    setGrantError(null);
    setGrantFieldErrors({});
  };

  return {
    employeeRecordId,
    setEmployeeRecordId,
    capabilityId,
    setCapabilityId,
    validFrom,
    setValidFrom,
    validUntil,
    setValidUntil,
    issuer,
    setIssuer,
    renewalDueDate,
    setRenewalDueDate,
    operationalNote,
    setOperationalNote,
    confirmed,
    setConfirmed,
    evidenceState,
    setEvidenceState,
    supersedesId,
    setSupersedesId,
    editingRecordId,
    setEditingRecordId,
    grantError,
    setGrantError,
    grantFieldErrors,
    setGrantFieldErrors,
    dateFieldsKey,
    resetGrantForm,
  };
}

type QualificationManagementGrantFields = ReturnType<typeof useQualificationManagementGrantFields>;

/** Marks the missing or contradictory grant fields and focuses the first; true when one is invalid. */
function grantFieldsInvalid({
  employeeRecordId,
  capabilityId,
  validFrom,
  validUntil,
  setGrantFieldErrors,
}: QualificationManagementGrantFields): boolean {
  const nextFieldErrors = {
    employee: employeeRecordId ? undefined : 'Bitte wähle einen Mitarbeiter aus.',
    capability: capabilityId ? undefined : 'Bitte wähle einen Begriff aus.',
    validFrom: validFrom ? undefined : 'Bitte gib ein Datum an.',
    validUntil:
      validUntil && validUntil < validFrom ? '„Gültig bis“ darf nicht vor „Gültig ab“ liegen.' : undefined,
  };
  setGrantFieldErrors(nextFieldErrors);
  return focusFirstInvalidField({
    'qualification-employee': nextFieldErrors.employee,
    'qualification-capability': nextFieldErrors.capability,
    'qualification-valid-from': nextFieldErrors.validFrom,
    'qualification-valid-until': nextFieldErrors.validUntil,
  });
}

/** The action input shared by add and update, and the entry the list shows until the server answers. */
function grantDraftFor(
  {
    employeeRecordId,
    capabilityId,
    validFrom,
    validUntil,
    issuer,
    renewalDueDate,
    operationalNote,
    confirmed,
    evidenceState,
    supersedesId,
    editingRecordId,
  }: QualificationManagementGrantFields,
  selectedDefinition: QualificationWorkspace['capabilities'][number] | null,
) {
  const sharedInput = {
    validFrom,
    validUntil: validUntil || null,
    issuer,
    renewalDueDate: renewalDueDate || null,
    confirmationStatus: confirmed ? ('confirmed' as const) : ('unconfirmed' as const),
    evidenceState,
    operationalNote,
  };
  const draft: EmployeeCapabilityRecord = {
    id: editingRecordId ?? crypto.randomUUID(),
    employeeRecordId,
    capabilityId,
    capabilityKind: selectedDefinition?.kind ?? 'skill',
    validFrom,
    validUntil: validUntil || null,
    issuer: issuer.trim() || null,
    renewalDueDate: renewalDueDate || null,
    confirmationStatus: sharedInput.confirmationStatus,
    evidenceState,
    operationalNote: operationalNote.trim() || null,
    supersedesId,
    supersededAt: null,
  };
  return { sharedInput, draft };
}

type GrantPersistence = {
  fields: QualificationManagementGrantFields;
  sharedInput: ReturnType<typeof grantDraftFor>['sharedInput'];
  draft: EmployeeCapabilityRecord;
  recordList: QualificationManagementRecordListState;
  settleRecord: (recordId: string) => void;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
};

/** Saves the drafted entry, then commits it under its saved id or rolls the echo back. */
async function persistGrant({
  fields,
  sharedInput,
  draft,
  recordList,
  settleRecord,
  showBanner,
}: GrantPersistence) {
  const { employeeRecordId, capabilityId, supersedesId, editingRecordId, setGrantError, resetGrantForm } =
    fields;
  try {
    const result = editingRecordId
      ? await updateEmployeeCapability({
          recordId: editingRecordId,
          ...sharedInput,
        })
      : await addEmployeeCapability({
          employeeRecordId,
          capabilityId,
          ...sharedInput,
          supersedesId,
        });
    if (!result.success) {
      recordList.revert(
        draft.id,
        describeFailure(
          result.error,
          { overlap: 'Der Zeitraum überschneidet sich mit einem bestehenden Eintrag.' },
          'Der Eintrag konnte nicht gespeichert werden.',
        ),
        setGrantError,
      );
      return;
    }
    const savedId = 'recordId' in result && typeof result.recordId === 'string' ? result.recordId : draft.id;
    if (savedId !== draft.id) recordList.commit(draft.id, { ...draft, id: savedId });
    resetGrantForm();
    showBanner({
      variant: 'success',
      message: 'Der Eintrag wurde gespeichert.',
    });
    settleRecord(savedId);
  } catch {
    recordList.revert(draft.id, 'Der Eintrag konnte nicht gespeichert werden.', setGrantError);
  }
}

type QualificationManagementGrantFormOptions = {
  definitionById: Map<string, QualificationWorkspace['capabilities'][number]>;
  recordList: QualificationManagementRecordListState;
  settleRecord: (recordId: string) => void;
  runAction: ReturnType<typeof useBusyIds>['run'];
};

/**
 * The grant form doubles as the edit and renewal form: the entry list fills it
 * through the setters, and saving echoes the draft into the optimistic list.
 */
export function useQualificationManagementGrantForm({
  definitionById,
  recordList,
  settleRecord,
  runAction,
}: QualificationManagementGrantFormOptions) {
  const { showBanner } = useBanner();
  const fields = useQualificationManagementGrantFields();
  const { capabilityId, supersedesId, editingRecordId, setGrantError } = fields;
  const selectedDefinition = definitionById.get(capabilityId) ?? null;
  const isRecordIdentityLocked = Boolean(editingRecordId || supersedesId);

  const saveGrant = async () => {
    setGrantError(null);
    if (grantFieldsInvalid(fields)) return;
    const { sharedInput, draft } = grantDraftFor(fields, selectedDefinition);
    if (editingRecordId) recordList.update(draft.id, draft);
    else recordList.insert(draft.id, draft);
    await runAction('save-record', () =>
      persistGrant({ fields, sharedInput, draft, recordList, settleRecord, showBanner }),
    );
  };

  return { ...fields, selectedDefinition, isRecordIdentityLocked, saveGrant };
}

'use client';

import { useLayoutEffect, useRef, useState } from 'react';

import { ERROR_MESSAGES, responsibilityErrorMessage } from '@/components/settings/responsibility-display';
import { useBanner } from '@/components/ui/banner';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { useServerAction } from '@/hooks/use-server-action';
import { createResponsibilityDelegation } from '@/lib/responsibilities/actions';
import type { ResponsibilitySettingsData } from '@/lib/responsibilities/server';
import { isAbsentForWholeWindow } from '@/lib/responsibilities/substitute-absence';
import {
  orderByPersonName,
  type OrganizationResponsibility,
  type ResponsibilityPerson,
} from '@/lib/responsibilities/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

type DelegationPersonErrors = {
  delegator?: string | undefined;
  substitute?: string | undefined;
};

/** The chosen people are kept whole, so a name stays on screen when the fresh rule no longer lists it. */
type DelegationEntries = {
  delegator: ResponsibilityPerson | null;
  substitute: ResponsibilityPerson | null;
  validFrom: string;
  validUntil: string;
  note: string;
};

type ResponsibilityDelegationForm = DelegationEntries & {
  baseHolders: ResponsibilityPerson[];
  isSaving: boolean;
  saveError: string | null;
  personErrors: DelegationPersonErrors;
  dateRangeError: string | null;
  canSave: boolean;
  /** The substitute is away on every day of the window: the dialog warns, and saving accepts it. */
  substituteAbsent: boolean;
  selectDelegator: (value: string) => void;
  selectSubstitute: (value: string) => void;
  change: (entered: Partial<DelegationEntries>) => void;
  handleOpenChange: (nextOpen: boolean) => void;
  handleSave: (event: React.FormEvent) => Promise<void>;
};

const includesPerson = (people: readonly ResponsibilityPerson[], person: ResponsibilityPerson) =>
  people.some((candidate) => candidate.employeeRecordId === person.employeeRecordId);

/** What the rule on the page says against the two chosen people; the save asks the server again. */
function personProblems(
  { delegator, substitute }: DelegationEntries,
  baseHolders: ResponsibilityPerson[],
  people: ResponsibilityPerson[],
): DelegationPersonErrors {
  const problems: DelegationPersonErrors = {};
  if (!delegator) problems.delegator = 'Bitte wähle die verantwortliche Person aus.';
  else if (!includesPerson(baseHolders, delegator))
    problems.delegator = ERROR_MESSAGES.responsibility_delegator_not_current_holder;
  if (!substitute) problems.substitute = 'Bitte wähle eine Vertretung aus.';
  else if (!includesPerson(people, substitute))
    problems.substitute = ERROR_MESSAGES.responsibility_substitute_not_active_member;
  else if (substitute.employeeRecordId === delegator?.employeeRecordId)
    problems.substitute = ERROR_MESSAGES.responsibility_delegation_same_person;
  return problems;
}

/** The refusals that belong to one of the two people stand at that field. */
function refusedPerson(code: string): DelegationPersonErrors | null {
  if (code === 'responsibility_delegator_not_current_holder') return { delegator: ERROR_MESSAGES[code] };
  if (code === 'responsibility_substitute_not_active_member') return { substitute: ERROR_MESSAGES[code] };
  return null;
}

type DelegationSaveContext = {
  responsibility: OrganizationResponsibility;
  entries: DelegationEntries;
  problems: DelegationPersonErrors;
  isSaving: boolean;
  dateRangeError: string | null;
  substituteAbsent: boolean;
  runSave: typeof createResponsibilityDelegation;
  setSaveError: (error: string | null) => void;
  /** The server found the substitute away on every day; the dialog warns for this choice. */
  markSubstituteAbsent: () => void;
  setPersonErrors: (errors: DelegationPersonErrors) => void;
  /** Reads the fresh rule; the open dialog keeps what was entered. */
  refresh: () => void;
  handleOpenChange: (nextOpen: boolean) => void;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
};

/**
 * The delegation dialog's submit: validation, then the save. Rebuilt on every
 * render like the inline handler it replaced, so it always reads the current fields.
 */
function useDelegationSave({
  responsibility,
  entries,
  problems,
  isSaving,
  dateRangeError,
  substituteAbsent,
  runSave,
  setSaveError,
  markSubstituteAbsent,
  setPersonErrors,
  refresh,
  handleOpenChange,
  showBanner,
}: DelegationSaveContext): (event: React.FormEvent) => Promise<void> {
  const current = useRef(entries);
  useLayoutEffect(() => {
    current.current = entries;
  }, [entries]);
  const showInvalid = (errors: DelegationPersonErrors, dates: string | null) => {
    return focusFirstInvalidField({
      [`${responsibility}-delegator`]: errors.delegator,
      [`${responsibility}-substitute`]: errors.substitute,
      [`${responsibility}-valid-until`]: dates ?? undefined,
    });
  };
  return async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSaving) return;
    // Eligibility depends on both current choices. Only empty fields need a submit to show an error.
    setPersonErrors({
      delegator: entries.delegator ? undefined : problems.delegator,
      substitute: entries.substitute ? undefined : problems.substitute,
    });
    if (showInvalid(problems, dateRangeError)) return;
    setSaveError(null);
    try {
      const result = await runSave({
        responsibility,
        delegatorEmployeeRecordId: entries.delegator?.employeeRecordId ?? '',
        substituteEmployeeRecordId: entries.substitute?.employeeRecordId ?? '',
        validFrom: entries.validFrom,
        validUntil: entries.validUntil,
        note: entries.note,
        acceptAbsentSubstitute: substituteAbsent,
      });
      if (!result.success && result.error === 'responsibility_substitute_absent') {
        // The warning is this failure's one surface; the next save accepts it.
        markSubstituteAbsent();
        return;
      }
      if (!result.success) {
        const refused = refusedPerson(result.error);
        if (refused) {
          const field = refused.delegator ? 'delegator' : 'substitute';
          if (current.current[field]?.employeeRecordId === entries[field]?.employeeRecordId) {
            setPersonErrors(refused);
            showInvalid(refused, null);
          }
          refresh();
        } else setSaveError(responsibilityErrorMessage(result.error));
        return;
      }
      // The action's response renders the route with the new delegation.
      handleOpenChange(false);
      showBanner({ message: 'Die Vertretung wurde eingetragen.', variant: 'success' });
    } catch {
      setSaveError(ERROR_MESSAGES.save_failed);
    }
  };
}

/** The holders a substitute can stand in for, by name: those who hold the responsibility themselves. */
function baseHoldersOf(
  { effective, people }: ResponsibilitySettingsData,
  responsibility: OrganizationResponsibility,
): ResponsibilityPerson[] {
  return orderByPersonName(
    effective[responsibility].holders.filter((holder) => holder.source.kind !== 'delegation'),
    people,
  ).flatMap((holder) => people.find((person) => person.employeeRecordId === holder.employeeRecordId) ?? []);
}

/**
 * The entries of one delegation. An untouched dialog follows the saved rule; from the first entry on,
 * everything stays as it stood on screen, also when somebody else saves another rule.
 */
function useDelegationEntries(businessDate: string, firstHolder: ResponsibilityPerson | null) {
  const [entered, setEntered] = useState<DelegationEntries | null>(null);
  const entries: DelegationEntries = entered ?? {
    delegator: firstHolder,
    substitute: null,
    validFrom: businessDate,
    validUntil: businessDate,
    note: '',
  };
  return {
    entries,
    change: (next: Partial<DelegationEntries>) => setEntered({ ...entries, ...next }),
    reset: () => setEntered(null),
  };
}

/**
 * Whether the chosen substitute is away on every day of the window: by the
 * owner's absence read, or by the server's answer to a save. The server's
 * finding holds for the exact choice it checked; a new choice asks again.
 */
function useAbsentSubstituteChoice({
  data,
  substituteId,
  validFrom,
  validUntil,
  canSave,
}: {
  data: ResponsibilitySettingsData;
  substituteId: string;
  validFrom: string;
  validUntil: string;
  canSave: boolean;
}): { substituteAbsent: boolean; markAbsent: () => void; reset: () => void } {
  const choiceKey = `${substituteId}|${validFrom}|${validUntil}`;
  const [serverAbsentChoice, setServerAbsentChoice] = useState<string | null>(null);
  const substituteAbsent =
    canSave &&
    (serverAbsentChoice === choiceKey ||
      isAbsentForWholeWindow(data.substituteAbsences ?? [], substituteId, validFrom, validUntil));
  return {
    substituteAbsent,
    markAbsent: () => setServerAbsentChoice(choiceKey),
    reset: () => setServerAbsentChoice(null),
  };
}

/** Once the page confirms a refusal, current eligibility takes over, including a later reinstatement. */
function usePersonErrors({ delegator, substitute }: DelegationEntries, problems: DelegationPersonErrors) {
  const state = useState<DelegationPersonErrors>({});
  const [errors, setErrors] = state;
  if (delegator && errors.delegator && problems.delegator === errors.delegator)
    setErrors({ ...errors, delegator: undefined });
  else if (substitute && errors.substitute && problems.substitute === errors.substitute)
    setErrors({ ...errors, substitute: undefined });
  return state;
}

/** Field state, validation and submission of one responsibility's delegation dialog. */
export function useResponsibilityDelegationForm({
  data,
  responsibility,
  onOpenChange,
}: {
  data: ResponsibilitySettingsData;
  responsibility: OrganizationResponsibility;
  onOpenChange: (open: boolean) => void;
}): ResponsibilityDelegationForm {
  const { showBanner } = useBanner();
  const { refresh } = useRouterRefresh();
  const baseHolders = baseHoldersOf(data, responsibility);
  const { entries, change, reset } = useDelegationEntries(data.businessDate, baseHolders[0] ?? null);
  const { delegator, substitute, validFrom, validUntil } = entries;
  const { run: runSave, isPending: isSaving } = useServerAction(createResponsibilityDelegation);
  const [saveError, setSaveError] = useState<string | null>(null);
  const problems = personProblems(entries, baseHolders, data.people);
  const [personErrors, setPersonErrors] = usePersonErrors(entries, problems);
  const dateRangeError = validUntil < validFrom ? 'Das Enddatum darf nicht vor dem Startdatum liegen.' : null;
  const canSave = !problems.delegator && !problems.substitute && dateRangeError === null;
  const absentChoice = useAbsentSubstituteChoice({
    data,
    substituteId: substitute?.employeeRecordId ?? '',
    validFrom,
    validUntil,
    canSave,
  });

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      reset();
      setSaveError(null);
      setPersonErrors({});
      absentChoice.reset();
    }
    onOpenChange(nextOpen);
  };

  /** Choosing a person clears that field's error. */
  const selectPerson = (field: 'delegator' | 'substitute') => (employeeRecordId: string) => {
    const person = [...data.people, delegator, substitute].find(
      (candidate) => candidate?.employeeRecordId === employeeRecordId,
    );
    change({ [field]: person ?? null });
    setPersonErrors((current) => ({ ...current, [field]: undefined }));
  };

  const handleSave = useDelegationSave({
    responsibility,
    entries,
    problems,
    isSaving,
    dateRangeError,
    substituteAbsent: absentChoice.substituteAbsent,
    runSave,
    setSaveError,
    markSubstituteAbsent: absentChoice.markAbsent,
    setPersonErrors,
    refresh,
    handleOpenChange,
    showBanner,
  });

  return {
    ...entries,
    baseHolders,
    isSaving,
    saveError,
    // An empty field is marked by the submit; a chosen person the rule no longer allows, at once.
    personErrors: {
      delegator: personErrors.delegator ?? (delegator ? problems.delegator : undefined),
      substitute: personErrors.substitute ?? (substitute ? problems.substitute : undefined),
    },
    dateRangeError,
    canSave,
    substituteAbsent: absentChoice.substituteAbsent,
    selectDelegator: selectPerson('delegator'),
    selectSubstitute: selectPerson('substitute'),
    change,
    handleOpenChange,
    handleSave,
  };
}

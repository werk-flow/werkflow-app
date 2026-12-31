'use client';

import type { ActionFailure } from '@/lib/action-result';
import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { useRouter } from 'next/navigation';
import { flushSync } from 'react-dom';

import { useJobEntityOptions, type JobEntityOptionsState } from '@/hooks/use-job-entity-options';
import { useServerAction } from '@/hooks/use-server-action';
import {
  createInstalledEquipment,
  replaceInstalledEquipment,
  updateInstalledEquipment,
} from '@/lib/installed-equipment/actions';
import type {
  EquipmentCarryOverInput,
  EquipmentDetail,
  EquipmentFormInput,
  EquipmentListItem,
  EquipmentRow,
} from '@/lib/installed-equipment/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import {
  EQUIPMENT_CHECKED_FIELD_IDS,
  GENERIC_EQUIPMENT_FORM_ERROR,
  equipmentErrorMessage,
  initialEquipmentForm,
  equipmentFieldErrors,
  hasEquipmentDateError,
  toEquipmentFormPayload,
  equipmentParentOptions,
  equipmentSiteOptions,
  type EquipmentFormMode,
  type EquipmentFormState,
  type EquipmentParentOption,
  type EquipmentCheckedField,
  type EquipmentSiteOption,
} from './equipment-form-state';
import type { EquipmentCarryOverController } from './equipment-carry-over';
import { useClientOption } from './use-client-option';

/** The values a list can show for a record before the server confirms it. */
export type EquipmentPendingDraft = Pick<
  EquipmentListItem,
  'id' | 'name' | 'category' | 'state' | 'clientName' | 'siteName' | 'manufacturer' | 'model'
>;

export type EquipmentCreateSubmission = {
  draft: EquipmentPendingDraft;
  /** Never rejects; a failure carries the German message for the caller's banner. */
  result: Promise<{ success: true } | (ActionFailure & { message: string })>;
};

type UseEquipmentFormOptions = {
  onOpenChange: (open: boolean) => void;
  mode: EquipmentFormMode;
  initial: EquipmentDetail | null | undefined;
  onSubmitted: ((submission: EquipmentCreateSubmission) => void) | undefined;
  onSaved: (() => void) | undefined;
  /** A replacement's choice per running plan and component; without it a replacement carries none. */
  carryOver: EquipmentCarryOverController | undefined;
  /** Takes the saved successor; true keeps the dialog open on the replacement's result. */
  onReplaced: ((successor: EquipmentRow, replacementKey: string) => boolean) | undefined;
};

export type EquipmentFormController = {
  form: EquipmentFormState;
  setForm: Dispatch<SetStateAction<EquipmentFormState>>;
  updateField: <Key extends keyof EquipmentFormState>(key: Key, value: EquipmentFormState[Key]) => void;
  error: string | null;
  fieldErrors: Partial<Record<EquipmentCheckedField, string>>;
  /** A submit was tried, so missing input shows its message. */
  attempted: boolean;
  /** Submits a date refused. Each one opens the dates' section, which holds no field while closed. */
  refusedDates: number;
  isPending: boolean;
  clientSearch: JobEntityOptionsState;
  clientOption: ReturnType<typeof useClientOption>;
  siteOptions: EquipmentSiteOption[];
  parentOptions: EquipmentParentOption[];
  handleSubmit: () => Promise<void>;
};

type EquipmentActionRunners = {
  runCreate: typeof createInstalledEquipment;
  runUpdate: typeof updateInstalledEquipment;
  runReplace: typeof replaceInstalledEquipment;
};

/** The list row a created record shows until the server confirms it. */
function pendingEquipmentDraft(
  equipmentId: string,
  form: EquipmentFormState,
  clientOptions: JobEntityOptionsState['options'],
  siteOptions: EquipmentSiteOption[],
): EquipmentPendingDraft {
  return {
    id: equipmentId,
    name: form.name.trim(),
    category: form.category,
    state: form.state,
    clientName: clientOptions.find((client) => client.value === form.clientId)?.label ?? '',
    siteName: siteOptions.find((site) => site.value === form.siteId)?.label ?? '',
    manufacturer: form.manufacturer || null,
    model: form.model || null,
  };
}

/** The create's outcome for the caller's banner; it never rejects. */
function equipmentSubmissionResult(
  created: ReturnType<typeof createInstalledEquipment>,
): EquipmentCreateSubmission['result'] {
  return created.then(
    (outcome) =>
      outcome.success
        ? { success: true as const }
        : {
            success: false as const,
            error: outcome.error,
            message: equipmentErrorMessage(outcome.error),
          },
    () => ({
      success: false as const,
      error: 'unexpected_error',
      message: GENERIC_EQUIPMENT_FORM_ERROR,
    }),
  );
}

/** The awaited create, edit or replace of the dialog's mode. */
async function saveEquipment({
  mode,
  initial,
  form,
  payload,
  idempotencyKey,
  effectiveAt,
  carryOver,
  runners: { runCreate, runUpdate, runReplace },
}: {
  mode: EquipmentFormMode;
  initial: EquipmentDetail | null | undefined;
  form: EquipmentFormState;
  payload: EquipmentFormInput;
  idempotencyKey: string;
  effectiveAt: string;
  carryOver: EquipmentCarryOverInput;
  runners: EquipmentActionRunners;
}) {
  if (mode === 'create') {
    return runCreate({
      ...payload,
      equipmentId: crypto.randomUUID(),
      idempotencyKey,
      effectiveAt,
    });
  }
  if (mode === 'edit' && initial) {
    return runUpdate({
      ...payload,
      equipmentId: initial.id,
      expectedVersion: initial.version,
      reason: form.reason ?? '',
      idempotencyKey,
    });
  }
  if (initial) {
    return runReplace({
      ...payload,
      predecessorId: initial.id,
      successorId: crypto.randomUUID(),
      expectedVersion: initial.version,
      effectiveAt,
      reason: form.reason ?? '',
      idempotencyKey,
      carryOver,
    });
  }
  return {
    success: false as const,
    error: 'installed_equipment_action_failed',
  };
}

/** Missing or refused input by control id, in visual order: the form's fields, then a replacement's choices. */
function submitErrorsById(
  invalidFields: Partial<Record<EquipmentCheckedField, string>>,
  carryOver: EquipmentCarryOverController | undefined,
): Record<string, string | undefined> {
  return {
    ...Object.fromEntries(EQUIPMENT_CHECKED_FIELD_IDS.map(([key, id]) => [id, invalidFields[key]])),
    ...carryOver?.errors,
  };
}

/**
 * The customer is searched on the server; its sites and equipment load
 * when it is chosen. A record under edit keeps its own labels meanwhile.
 */
function useEquipmentFormOptions(
  form: EquipmentFormState,
  initial: EquipmentDetail | null | undefined,
): Pick<EquipmentFormController, 'clientSearch' | 'clientOption' | 'siteOptions' | 'parentOptions'> {
  const clientSearch = useJobEntityOptions(
    { kind: 'clients', purpose: 'customer-work' },
    form.clientId ? [form.clientId] : [],
    initial ? [{ value: initial.clientId, label: initial.clientName }] : [],
  );
  const clientOption = useClientOption(form.clientId);
  const sites = clientOption.client?.sites ?? [];
  const siteOptions = equipmentSiteOptions(sites, form, initial);
  const parentOptions = equipmentParentOptions(sites, form, initial);
  return { clientSearch, clientOption, siteOptions, parentOptions };
}

/** The fields whose values must be unique: a serial number per manufacturer, an operator number per organization. */
const UNIQUE_IDENTIFIER_FIELDS = ['manufacturer', 'serialNumber', 'operatorNumber'] as const;

/** Why the last save failed. A used number is answered once its fields differ from the refused save's. */
function useEquipmentSaveFailure(
  form: EquipmentFormState,
  carryOver: EquipmentCarryOverController | undefined,
) {
  const [failure, setFailure] = useState<{ code: string; refused: EquipmentFormState } | null>(null);
  const answered =
    failure?.code === 'installed_equipment_duplicate_identifier' &&
    UNIQUE_IDENTIFIER_FIELDS.some((field) => form[field] !== failure.refused[field]);
  return {
    error:
      failure && !answered
        ? (carryOver?.errorMessage(failure.code) ?? equipmentErrorMessage(failure.code))
        : null,
    setFailure,
  };
}

/** Whether a submit was tried, and how many a date refused. */
function useSubmitMarks() {
  const [attempted, setAttempted] = useState(false);
  const [refusedDates, setRefusedDates] = useState(0);
  /** Renders at once: the dates' section is open before the focus looks for its date. */
  const markSubmit = (dateRefused: boolean): void =>
    flushSync(() => {
      setAttempted(true);
      if (dateRefused) setRefusedDates((count) => count + 1);
    });
  return { attempted, refusedDates, markSubmit };
}

/** Form state, dependent option lists and the create/edit/replace submit of the equipment dialog. */
export function useEquipmentForm({
  onOpenChange,
  mode,
  initial: current,
  onSubmitted,
  onSaved,
  carryOver,
  onReplaced,
}: UseEquipmentFormOptions): EquipmentFormController {
  const router = useRouter();
  const { run: runCreate, isPending: isCreating } = useServerAction(createInstalledEquipment);
  const { run: runUpdate, isPending: isUpdating } = useServerAction(updateInstalledEquipment);
  const { run: runReplace, isPending: isReplacing } = useServerAction(replaceInstalledEquipment);
  // The dialog mounts per opening. A live read must not advance the version under this draft.
  const [initial] = useState(current);
  const [form, setForm] = useState<EquipmentFormState>(() => initialEquipmentForm(mode, initial));
  const { error, setFailure } = useEquipmentSaveFailure(form, carryOver);
  const { attempted, refusedDates, markSubmit } = useSubmitMarks();

  const options = useEquipmentFormOptions(form, initial);
  const isPending = isCreating || isUpdating || isReplacing;
  const invalidFields = equipmentFieldErrors(form, mode);
  const fieldErrors = attempted ? invalidFields : {};

  const payload = useMemo<EquipmentFormInput>(() => toEquipmentFormPayload(form), [form]);

  function updateField<Key extends keyof EquipmentFormState>(key: Key, value: EquipmentFormState[Key]): void {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(): Promise<void> {
    setFailure(null);
    markSubmit(hasEquipmentDateError(invalidFields));
    if (focusFirstInvalidField(submitErrorsById(invalidFields, mode === 'replace' ? carryOver : undefined))) {
      return;
    }
    const idempotencyKey = crypto.randomUUID();
    const effectiveAt = new Date().toISOString();
    if (mode === 'create' && onSubmitted) {
      const equipmentId = crypto.randomUUID();
      onSubmitted({
        draft: pendingEquipmentDraft(equipmentId, form, options.clientSearch.options, options.siteOptions),
        result: equipmentSubmissionResult(
          runCreate({ ...payload, equipmentId, idempotencyKey, effectiveAt }),
        ),
      });
      onOpenChange(false);
      return;
    }
    const result = await saveEquipment({
      mode,
      initial,
      form,
      payload,
      idempotencyKey,
      effectiveAt,
      carryOver: carryOver?.input ?? { plans: [], components: [] },
      runners: { runCreate, runUpdate, runReplace },
    }).catch(() => ({ success: false as const, error: 'unexpected_error' }));
    if (!result.success) {
      setFailure({ code: result.error, refused: form });
      return;
    }
    if (mode === 'replace' && onReplaced?.(result.equipment, idempotencyKey)) return;
    onOpenChange(false);
    if (mode === 'edit' && onSaved) {
      onSaved();
      return;
    }
    // The action revalidates, so its response already carries fresh route data.
    router.push(`/service/anlagen/${encodeURIComponent(result.equipment.equipment_number)}`);
  }

  return {
    form,
    setForm,
    updateField,
    error,
    fieldErrors,
    attempted,
    refusedDates,
    isPending,
    ...options,
    handleSubmit,
  };
}

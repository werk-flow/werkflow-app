'use client';

import type { ActionFailure } from '@/lib/action-result';
import { describeFailure } from '@werkflow/copy/action-messages';
import { useRef, useState, type Dispatch, type SetStateAction } from 'react';

import { useServerAction } from '@/hooks/use-server-action';
import { createMaintenancePlan, reviseMaintenancePlan } from '@/lib/maintenance/actions';
import type {
  MaintenancePlanInput,
  MaintenancePlanItem,
  MaintenanceTemplateOption,
} from '@/lib/maintenance/types';
import type { ServiceCaseClientOption } from '@/lib/service-cases/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { useClientOption } from './use-client-option';
import {
  EMPTY_MAINTENANCE_PLAN_FORM,
  GENERIC_MAINTENANCE_PLAN_ERROR,
  MAINTENANCE_PLAN_ERROR_MESSAGES,
  MAINTENANCE_PLAN_REQUIRED_FIELD_IDS,
  formFromPlan,
  missingMaintenancePlanFields,
  toMaintenancePlanInput,
  type MaintenancePlanFormState,
  type MaintenancePlanRequiredField,
} from './maintenance-plan-form-state';

/** The values the workspace can show for a plan before the server confirms it. */
export type MaintenancePlanPendingDraft = {
  kind: 'plan';
  id: string;
  clientName: string;
  siteName: string;
  templateName: string;
  intervalMonths: number;
  status: 'draft' | 'active';
};

export type MaintenancePlanCreateSubmission = {
  draft: MaintenancePlanPendingDraft;
  /** Never rejects; a failure carries the German message for the caller's banner. */
  result: Promise<{ success: true } | (ActionFailure & { message: string })>;
};

type UseMaintenancePlanFormOptions = {
  onOpenChange: (open: boolean) => void;
  /** Null: the catalog read failed, and the template field shows the failure. */
  templates: MaintenanceTemplateOption[] | null;
  initial: MaintenancePlanItem | undefined;
  /** The values a new plan starts with, such as those of the plan a replacement ended. */
  prefill: MaintenancePlanFormState | undefined;
  onSubmitted: ((submission: MaintenancePlanCreateSubmission) => void) | undefined;
  onSaved: (() => void) | undefined;
  /** Takes over from closing the dialog once the server saved a new plan. */
  onCreated: (() => void) | undefined;
};

export type MaintenancePlanFormController = {
  form: MaintenancePlanFormState;
  setForm: Dispatch<SetStateAction<MaintenancePlanFormState>>;
  error: string | null;
  fieldErrors: Partial<Record<MaintenancePlanRequiredField, string>>;
  isPending: boolean;
  /** The chosen customer's sites and equipment, read when the customer is chosen. */
  clientOption: ReturnType<typeof useClientOption>;
  site: ServiceCaseClientOption['sites'][number] | undefined;
  submit: () => void;
};

/** The create's outcome for the caller's banner; it never rejects. */
function planSubmissionResult(
  created: ReturnType<typeof createMaintenancePlan>,
): MaintenancePlanCreateSubmission['result'] {
  return created.then(
    (outcome) =>
      outcome.success
        ? { success: true as const }
        : {
            success: false as const,
            error: outcome.error,
            message: describeFailure(
              outcome.error,
              MAINTENANCE_PLAN_ERROR_MESSAGES,
              GENERIC_MAINTENANCE_PLAN_ERROR,
            ),
          },
    () => ({
      success: false as const,
      error: 'unexpected_error',
      message: GENERIC_MAINTENANCE_PLAN_ERROR,
    }),
  );
}

/** Form state and the create/revise submit of the maintenance plan dialog. */
export function useMaintenancePlanForm({
  onOpenChange,
  templates,
  initial,
  prefill,
  onSubmitted,
  onSaved,
  onCreated,
}: UseMaintenancePlanFormOptions): MaintenancePlanFormController {
  const [form, setForm] = useState<MaintenancePlanFormState>(() =>
    initial ? formFromPlan(initial) : (prefill ?? EMPTY_MAINTENANCE_PLAN_FORM),
  );
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const mutationIdentity = useRef({
    planId: initial?.id ?? crypto.randomUUID(),
    revisionId: crypto.randomUUID(),
    idempotencyKey: crypto.randomUUID(),
  });
  const clientOption = useClientOption(form.clientId);
  const client = clientOption.client;
  const site = client?.sites.find((item) => item.id === form.siteId);
  function buildInput(): MaintenancePlanInput {
    return toMaintenancePlanInput(form, mutationIdentity.current);
  }
  const { run, isPending } = useServerAction(
    async (submittedCreate?: ReturnType<typeof createMaintenancePlan>) => {
      setError(null);
      const result = submittedCreate
        ? await submittedCreate
        : initial
          ? await reviseMaintenancePlan({
              ...buildInput(),
              expectedVersion: initial.version,
            })
          : await createMaintenancePlan(buildInput());
      if (!result.success) {
        setError(
          describeFailure(result.error, MAINTENANCE_PLAN_ERROR_MESSAGES, GENERIC_MAINTENANCE_PLAN_ERROR),
        );
        return;
      }
      if (!initial && onCreated) return onCreated();
      onOpenChange(false);
      // Without a caller's live read, the action's response renders the route.
      if (initial && onSaved) onSaved();
    },
  );
  const missingFields = missingMaintenancePlanFields(form, Boolean(initial));
  const fieldErrors = attempted ? missingFields : {};

  function submit(): void {
    setError(null);
    setAttempted(true);
    const errorsById = Object.fromEntries(
      MAINTENANCE_PLAN_REQUIRED_FIELD_IDS.map(([key, id]) => [id, missingFields[key]]),
    );
    if (focusFirstInvalidField(errorsById)) return;
    if (!initial && onSubmitted) {
      const createResult = createMaintenancePlan(buildInput());
      onSubmitted({
        draft: {
          kind: 'plan',
          id: mutationIdentity.current.planId,
          clientName: client?.name ?? '',
          siteName: site?.name ?? '',
          templateName:
            templates?.find((template) => template.versionId === form.templateVersionId)?.name ?? '',
          intervalMonths: Number(form.intervalMonths),
          status: form.status,
        },
        result: planSubmissionResult(createResult),
      });
      // The pending list and this dialog observe the same request. Keep the
      // form mounted until the server accepts it so a correctable domain
      // error (for example a missing overlap reason) remains beside the
      // user's filled values.
      void run(createResult).catch(() => setError(GENERIC_MAINTENANCE_PLAN_ERROR));
      return;
    }
    void run().catch(() => setError(GENERIC_MAINTENANCE_PLAN_ERROR));
  }

  return { form, setForm, error, fieldErrors, isPending, clientOption, site, submit };
}

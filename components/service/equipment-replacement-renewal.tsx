'use client';

import { useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';

import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SectionError } from '@/components/ui/section-error';
import { useBanner } from '@/components/ui/banner';
import { useClientRead, type ReadFailure } from '@/hooks/use-client-read';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import {
  renewedContractFields,
  renewedContractSelection,
  renewedPlanSchedule,
  type ReplacementRenewal,
} from '@/lib/installed-equipment/replacement-renewal';
import type { EquipmentDetail, EquipmentRow } from '@/lib/installed-equipment/types';
import { readInBackground } from '@/lib/data/background-read-client';
import type { MaintenanceCoverageCreated } from './use-maintenance-coverage-form';
import type { MaintenanceTemplateOption } from '@/lib/maintenance/types';
import { MaintenanceCoverageDialog } from './maintenance-coverage-dialog';
import { MaintenancePlanDialog } from './maintenance-plan-dialog';
import { EMPTY_MAINTENANCE_PLAN_FORM, type MaintenancePlanFormState } from './maintenance-plan-form-state';

/** How far the office renewed one ended plan: nothing yet, the contract, or contract and plan. */
type RenewalProgress = { coverage: MaintenanceCoverageCreated; planSaved: boolean };

type RenewalStep =
  /** `renewed` is the row the office came back from. */
  | { kind: 'result'; renewed?: ReplacementRenewal | undefined }
  | { kind: 'contract'; renewal: ReplacementRenewal }
  | { kind: 'plan'; renewal: ReplacementRenewal; coverage: MaintenanceCoverageCreated };

/** What the plan form needs from the server once its contract is saved. */
type PreparedPlan = { nextDueDate: string | null; templates: MaintenanceTemplateOption[] };

/** The successor's new plan, pre-filled from the plan the replacement ended. */
function successorPlanForm(
  renewal: ReplacementRenewal,
  predecessor: EquipmentDetail,
  successor: EquipmentRow,
  coverageId: string,
  prepared: PreparedPlan,
): MaintenancePlanFormState {
  const { terms } = renewal.plan;
  return {
    ...EMPTY_MAINTENANCE_PLAN_FORM,
    ...renewedPlanSchedule(
      { ...renewal.plan, nextDueDate: prepared.nextDueDate },
      new Set(prepared.templates.map((template) => template.versionId)),
      getBusinessTodayIso(),
    ),
    clientId: predecessor.clientId,
    siteId: predecessor.siteId,
    maintenanceCoverageId: coverageId,
    intervalMonths: String(terms.intervalMonths),
    dueWindowBeforeDays: String(terms.dueWindowBeforeDays),
    dueWindowAfterDays: String(terms.dueWindowAfterDays),
    plannedDurationMinutes: String(terms.plannedDurationMinutes),
    nextDueBasis: terms.nextDueBasis,
    operationalInstructions: terms.operationalInstructions ?? '',
    equipmentIds: [successor.id],
  };
}

/** One ended plan with its contract and the step that renews it. */
function RenewalRow({
  renewal,
  progress,
  busy,
  failure,
  disabled,
  takesFocus,
  onRenew,
}: {
  renewal: ReplacementRenewal;
  progress: RenewalProgress | undefined;
  busy: boolean;
  failure: ReadFailure | null;
  disabled: boolean;
  takesFocus: boolean;
  onRenew: () => void;
}): ReactElement {
  const { plan, contract } = renewal;
  const subjectId = `replacement-renewal-${plan.id}`;
  const action = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (takesFocus && !disabled) action.current?.focus();
  }, [takesFocus, disabled]);
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 md:flex-row md:items-center md:justify-between">
      <div id={subjectId} className="min-w-0 space-y-1 text-sm">
        <p className="font-medium">
          Wartungsplan {plan.planNumber} · {plan.templateName}
        </p>
        <p className="text-muted-foreground">
          Endet mit dem alten Gerät. Offene Fälligkeiten sind mit „Gerät getauscht“ geschlossen.
        </p>
        <p className="text-muted-foreground">Wartungsvertrag {contract.coverageNumber}</p>
      </div>
      {failure ? (
        <SectionError failure={failure} retryRef={action} className="max-w-sm py-0" />
      ) : progress?.planSaved ? (
        <StatusPill domain="contractRenewal" state="done" wrap>
          Neuer Vertrag und Plan angelegt
        </StatusPill>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="shrink-0"
          ref={action}
          aria-describedby={subjectId}
          pending={busy}
          disabled={disabled}
          onClick={onRenew}
        >
          {progress ? 'Wartungsplan anlegen' : 'Neuen Wartungsvertrag anlegen'}
        </Button>
      )}
    </li>
  );
}

function RenewalResult({
  renewals,
  progress,
  current,
  loading,
  failure,
  renew,
}: {
  renewals: readonly ReplacementRenewal[];
  progress: ReadonlyMap<string, RenewalProgress>;
  /** The row whose plan is loading or failed to load, or the row the office came back from. */
  current: ReplacementRenewal | undefined;
  loading: boolean;
  failure: ReadFailure | null;
  renew: (renewal: ReplacementRenewal) => void;
}): ReactElement {
  // The result replaces the focused form in the same dialog: the current row keeps the focus, else the first open one.
  const open = renewals.filter(({ plan }) => !progress.get(plan.id)?.planSaved);
  const focused = open.find(({ plan }) => plan.id === current?.plan.id) ?? open[0];
  return (
    <ul className="divide-y" aria-label="Beendete Wartungspläne">
      {renewals.map((renewal) => {
        const isCurrent = renewal.plan.id === current?.plan.id;
        return (
          <RenewalRow
            key={renewal.plan.id}
            renewal={renewal}
            progress={progress.get(renewal.plan.id)}
            busy={loading && isCurrent}
            failure={isCurrent ? failure : null}
            disabled={loading}
            takesFocus={renewal.plan.id === focused?.plan.id}
            onRenew={() => renew(renewal)}
          />
        );
      })}
    </ul>
  );
}

function RenewalDialogs({
  step,
  predecessor,
  successor,
  prepared,
  onClose,
  onContractCreated,
  onPlanCreated,
}: {
  step: RenewalStep;
  predecessor: EquipmentDetail;
  successor: EquipmentRow;
  prepared: PreparedPlan | undefined;
  onClose: () => void;
  onContractCreated: (coverage: MaintenanceCoverageCreated) => void;
  onPlanCreated: () => void;
}): ReactNode {
  if (step.kind === 'contract')
    return (
      <MaintenanceCoverageDialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        prefill={renewedContractFields(step.renewal.contract)}
        onCreated={onContractCreated}
      />
    );
  if (step.kind === 'plan' && prepared) {
    const selection = renewedContractSelection(step.coverage, successor);
    return (
      <MaintenancePlanDialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        templates={prepared.templates}
        notice={selection.notice}
        prefill={successorPlanForm(step.renewal, predecessor, successor, selection.coverageId, prepared)}
        onCreated={onPlanCreated}
      />
    );
  }
  return null;
}

/** Loads only the plan's inputs, once its contract is saved: a retry never repeats that save. */
function useRenewalPlanRead(predecessorId: string, replacementKey: string | null, step: RenewalStep) {
  const planId = step.kind === 'plan' ? step.renewal.plan.id : '';
  return useClientRead({
    read: (signal) =>
      readInBackground(
        'replacement-renewal-plan',
        { predecessorId, replacementKey: replacementKey ?? '', planId },
        signal,
      ),
    deps: [predecessorId, replacementKey, planId],
    enabled: planId !== '' && replacementKey !== null,
    failureMessage: 'Die Angaben für den Wartungsplan konnten nicht geladen werden.',
  });
}

/** Optional contract and plan creation after the replacement has been saved. */
export function useReplacementRenewal({
  predecessor,
  successor,
  replacementKey,
  renewals,
}: {
  predecessor: EquipmentDetail;
  successor: EquipmentRow | null;
  replacementKey: string | null;
  renewals: readonly ReplacementRenewal[];
}): { result: ReactNode; dialogs: ReactNode; formOpen: boolean } {
  const [step, setStep] = useState<RenewalStep>({ kind: 'result' });
  const [progress, setProgress] = useState<ReadonlyMap<string, RenewalProgress>>(new Map());
  const { showBanner } = useBanner();
  const planRead = useRenewalPlanRead(predecessor.id, replacementKey, step);
  function renew(renewal: ReplacementRenewal): void {
    const saved = progress.get(renewal.plan.id);
    setStep(saved ? { kind: 'plan', renewal, coverage: saved.coverage } : { kind: 'contract', renewal });
  }
  function contractCreated(coverage: MaintenanceCoverageCreated): void {
    if (step.kind !== 'contract') return;
    showBanner({ variant: 'success', message: 'Der neue Wartungsvertrag wurde angelegt.' });
    setProgress((current) => new Map(current).set(step.renewal.plan.id, { coverage, planSaved: false }));
    setStep({ kind: 'plan', renewal: step.renewal, coverage });
  }
  function planCreated(): void {
    if (step.kind !== 'plan') return;
    showBanner({ variant: 'success', message: 'Der neue Wartungsplan wurde angelegt.' });
    setProgress((current) =>
      new Map(current).set(step.renewal.plan.id, { coverage: step.coverage, planSaved: true }),
    );
    setStep({ kind: 'result' });
  }
  const current = step.kind === 'result' ? step.renewed : step.renewal;
  if (!successor) return { result: null, dialogs: null, formOpen: true };
  return {
    result: (
      <RenewalResult
        renewals={renewals}
        progress={progress}
        current={current}
        loading={planRead.loading}
        failure={planRead.failure}
        renew={renew}
      />
    ),
    dialogs: (
      <RenewalDialogs
        step={step}
        predecessor={predecessor}
        successor={successor}
        prepared={planRead.data}
        onClose={() => setStep({ kind: 'result', renewed: current })}
        onContractCreated={contractCreated}
        onPlanCreated={planCreated}
      />
    ),
    // The plan form opens once its inputs are here; until then the row shows the read and its failure.
    formOpen: step.kind === 'result' || (step.kind === 'plan' && !planRead.data),
  };
}

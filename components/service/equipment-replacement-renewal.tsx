'use client';

import { useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';

import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useServerAction } from '@/hooks/use-server-action';
import { ErrorText } from '@/components/ui/error-text';
import { useBanner } from '@/components/ui/banner';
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
  | { kind: 'result' }
  | { kind: 'contract'; renewal: ReplacementRenewal }
  | { kind: 'plan'; renewal: ReplacementRenewal; coverage: MaintenanceCoverageCreated };

/** The successor's new plan, pre-filled from the plan the replacement ended. */
function successorPlanForm(
  renewal: ReplacementRenewal,
  predecessor: EquipmentDetail,
  successor: EquipmentRow,
  coverageId: string,
  templates: readonly MaintenanceTemplateOption[] | null,
): MaintenancePlanFormState {
  const { terms } = renewal.plan;
  return {
    ...EMPTY_MAINTENANCE_PLAN_FORM,
    ...renewedPlanSchedule(
      renewal.plan,
      new Set((templates ?? []).map((template) => template.versionId)),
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
  failed,
  disabled,
  takesFocus,
  onRenew,
}: {
  renewal: ReplacementRenewal;
  progress: RenewalProgress | undefined;
  busy: boolean;
  failed: boolean;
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
        {failed && (
          <ErrorText>
            Die Angaben für den Wartungsplan konnten nicht geladen werden. Bitte versuche es erneut.
          </ErrorText>
        )}
      </div>
      {progress?.planSaved ? (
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
  preparation,
  renew,
}: {
  renewals: readonly ReplacementRenewal[];
  progress: ReadonlyMap<string, RenewalProgress>;
  preparation: ReturnType<typeof useRenewalPlanPreparation>;
  renew: (renewal: ReplacementRenewal) => Promise<void>;
}): ReactElement {
  // The result replaces the focused form in the same dialog: a failed row takes the focus, else the first open one.
  const focusedPlanId = preparation.failed
    ? preparation.planId
    : renewals.find(({ plan }) => !progress.get(plan.id)?.planSaved)?.plan.id;
  return (
    <ul className="divide-y" aria-label="Beendete Wartungspläne">
      {renewals.map((renewal) => (
        <RenewalRow
          key={renewal.plan.id}
          renewal={renewal}
          progress={progress.get(renewal.plan.id)}
          busy={preparation.isPending && preparation.planId === renewal.plan.id}
          failed={preparation.failed && preparation.planId === renewal.plan.id}
          disabled={preparation.isPending}
          takesFocus={renewal.plan.id === focusedPlanId}
          onRenew={() => void renew(renewal)}
        />
      ))}
    </ul>
  );
}

function RenewalDialogs({
  step,
  predecessor,
  successor,
  templates,
  onClose,
  onContractCreated,
  onPlanCreated,
}: {
  step: RenewalStep;
  predecessor: EquipmentDetail;
  successor: EquipmentRow;
  templates: MaintenanceTemplateOption[] | null;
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
  if (step.kind === 'plan') {
    const selection = renewedContractSelection(step.coverage, successor);
    return (
      <MaintenancePlanDialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        templates={templates}
        notice={selection.notice}
        prefill={successorPlanForm(step.renewal, predecessor, successor, selection.coverageId, templates)}
        onCreated={onPlanCreated}
      />
    );
  }
  return null;
}

/** Loads only the plan's inputs. A failure returns to the saved contract's retry, never repeats its save. */
function useRenewalPlanPreparation(
  predecessorId: string,
  replacementKey: string | null,
  onPrepared: (
    renewal: ReplacementRenewal,
    coverage: MaintenanceCoverageCreated,
    templates: MaintenanceTemplateOption[],
  ) => void,
) {
  const [planId, setPlanId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { run, isPending } = useServerAction(
    async (renewal: ReplacementRenewal, coverage: MaintenanceCoverageCreated) => {
      setPlanId(renewal.plan.id);
      setFailed(false);
      if (!replacementKey) return;
      try {
        const prepared = await readInBackground('replacement-renewal-plan', {
          predecessorId,
          replacementKey,
          planId: renewal.plan.id,
        });
        if (!prepared.success) {
          setFailed(true);
          return;
        }
        onPrepared(
          { ...renewal, plan: { ...renewal.plan, nextDueDate: prepared.nextDueDate } },
          coverage,
          prepared.templates,
        );
      } catch {
        setFailed(true);
      }
    },
  );
  return { run, isPending, failed, planId };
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
  const [templates, setTemplates] = useState<MaintenanceTemplateOption[] | null>(null);
  const { showBanner } = useBanner();
  const preparation = useRenewalPlanPreparation(
    predecessor.id,
    replacementKey,
    (renewal, coverage, loaded) => {
      setTemplates(loaded);
      setStep({ kind: 'plan', renewal, coverage });
    },
  );
  async function renew(renewal: ReplacementRenewal): Promise<void> {
    const saved = progress.get(renewal.plan.id);
    if (saved) await preparation.run(renewal, saved.coverage);
    else setStep({ kind: 'contract', renewal });
  }
  function contractCreated(coverage: MaintenanceCoverageCreated): void {
    if (step.kind !== 'contract') return;
    showBanner({ variant: 'success', message: 'Der neue Wartungsvertrag wurde angelegt.' });
    setProgress((current) => new Map(current).set(step.renewal.plan.id, { coverage, planSaved: false }));
    setStep({ kind: 'result' });
    void preparation.run(step.renewal, coverage);
  }
  function planCreated(): void {
    if (step.kind !== 'plan') return;
    showBanner({ variant: 'success', message: 'Der neue Wartungsplan wurde angelegt.' });
    setProgress((current) =>
      new Map(current).set(step.renewal.plan.id, { coverage: step.coverage, planSaved: true }),
    );
    setStep({ kind: 'result' });
  }
  if (!successor) return { result: null, dialogs: null, formOpen: true };
  return {
    result: <RenewalResult renewals={renewals} progress={progress} preparation={preparation} renew={renew} />,
    dialogs: (
      <RenewalDialogs
        step={step}
        predecessor={predecessor}
        successor={successor}
        templates={templates}
        onClose={() => setStep({ kind: 'result' })}
        onContractCreated={contractCreated}
        onPlanCreated={planCreated}
      />
    ),
    formOpen: step.kind === 'result',
  };
}

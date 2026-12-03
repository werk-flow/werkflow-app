'use client';

import { useState, type ReactElement, type ReactNode } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DialogBody, DialogFooter } from '@/components/ui/dialog';
import { useServerAction } from '@/hooks/use-server-action';
import { ErrorText } from '@/components/ui/error-text';
import { useBanner } from '@/components/ui/banner';
import { getBusinessTodayIso } from '@/lib/date-time/berlin';
import {
  renewedContractFields,
  renewedPlanSchedule,
  type ReplacementRenewal,
} from '@/lib/installed-equipment/replacement-renewal';
import type { EquipmentDetail, EquipmentRow } from '@/lib/installed-equipment/types';
import { getMaintenanceCatalogs } from '@/lib/maintenance/actions';
import type { MaintenanceTemplateOption } from '@/lib/maintenance/types';
import { MaintenanceCoverageDialog } from './maintenance-coverage-dialog';
import { MaintenancePlanDialog } from './maintenance-plan-dialog';
import { EMPTY_MAINTENANCE_PLAN_FORM, type MaintenancePlanFormState } from './maintenance-plan-form-state';

/** How far the office renewed one ended plan: nothing yet, the contract, or contract and plan. */
type RenewalProgress = { coverageId: string; planSaved: boolean };

type RenewalStep =
  | { kind: 'result' }
  | { kind: 'contract'; renewal: ReplacementRenewal }
  | { kind: 'plan'; renewal: ReplacementRenewal; coverageId: string };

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
  onRenew,
}: {
  renewal: ReplacementRenewal;
  progress: RenewalProgress | undefined;
  busy: boolean;
  onRenew: () => void;
}): ReactElement {
  const { plan, contract } = renewal;
  const subjectId = `replacement-renewal-${plan.id}`;
  return (
    <li className="flex flex-col gap-3 rounded-md border p-3 sm:flex-row sm:items-start sm:justify-between">
      <div id={subjectId} className="min-w-0 space-y-1 text-sm">
        <p className="font-medium">
          Wartungsplan {plan.planNumber} · {plan.templateName}
        </p>
        <p className="text-muted-foreground">
          Endet mit dem alten Gerät. Offene Fälligkeiten sind mit „Gerät getauscht“ geschlossen.
        </p>
        <p className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
          Wartungsvertrag {contract.coverageNumber}
        </p>
      </div>
      {progress?.planSaved ? (
        <Badge variant="success">Neuer Vertrag und Plan angelegt</Badge>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="shrink-0"
          aria-describedby={subjectId}
          pending={busy}
          disabled={busy}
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
  isPending,
  renew,
  error,
  onLeave,
}: {
  renewals: readonly ReplacementRenewal[];
  progress: ReadonlyMap<string, RenewalProgress>;
  isPending: boolean;
  renew: (renewal: ReplacementRenewal) => Promise<void>;
  error: string | null;
  onLeave: () => void;
}): ReactElement {
  return (
    <>
      <DialogBody>
        <ul className="space-y-3" aria-label="Beendete Wartungspläne">
          {renewals.map((renewal) => (
            <RenewalRow
              key={renewal.plan.id}
              renewal={renewal}
              progress={progress.get(renewal.plan.id)}
              busy={isPending}
              onRenew={() => void renew(renewal)}
            />
          ))}
        </ul>
        <ErrorText>{error}</ErrorText>
      </DialogBody>
      <DialogFooter>
        <Button type="button" onClick={onLeave}>
          Zum Nachfolger
        </Button>
      </DialogFooter>
    </>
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
  onContractCreated: (coverageId: string) => void;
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
  if (step.kind === 'plan')
    return (
      <MaintenancePlanDialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        templates={templates}
        prefill={successorPlanForm(step.renewal, predecessor, successor, step.coverageId, templates)}
        onCreated={onPlanCreated}
      />
    );
  return null;
}

/** Optional contract and plan creation after the replacement has been saved. */
export function useReplacementRenewal({
  predecessor,
  successor,
  renewals,
  onLeave,
}: {
  predecessor: EquipmentDetail;
  successor: EquipmentRow | null;
  renewals: readonly ReplacementRenewal[];
  onLeave: () => void;
}): { result: ReactNode; dialogs: ReactNode; formOpen: boolean } {
  const [step, setStep] = useState<RenewalStep>({ kind: 'result' });
  const [progress, setProgress] = useState<ReadonlyMap<string, RenewalProgress>>(new Map());
  const [templates, setTemplates] = useState<MaintenanceTemplateOption[] | null>(null);
  const { showBanner } = useBanner();
  const [error, setError] = useState<string | null>(null);
  const { run: renew, isPending } = useServerAction(async (renewal: ReplacementRenewal) => {
    setError(null);
    try {
      if (!templates) {
        const catalogs = await getMaintenanceCatalogs();
        if (!catalogs.success) {
          setError('Die Arbeitsvorlagen konnten nicht geladen werden. Bitte versuche es erneut.');
          return;
        }
        setTemplates(catalogs.catalogs.templates);
      }
      const coverageId = progress.get(renewal.plan.id)?.coverageId;
      setStep(coverageId ? { kind: 'plan', renewal, coverageId } : { kind: 'contract', renewal });
    } catch {
      setError('Die Arbeitsvorlagen konnten nicht geladen werden. Bitte versuche es erneut.');
    }
  });
  function contractCreated(coverageId: string): void {
    if (step.kind !== 'contract') return;
    showBanner({ variant: 'success', message: 'Der neue Wartungsvertrag wurde angelegt.' });
    setProgress((current) => new Map(current).set(step.renewal.plan.id, { coverageId, planSaved: false }));
    setStep({ kind: 'plan', renewal: step.renewal, coverageId });
  }
  function planCreated(): void {
    if (step.kind !== 'plan') return;
    showBanner({ variant: 'success', message: 'Der neue Wartungsplan wurde angelegt.' });
    setProgress((current) =>
      new Map(current).set(step.renewal.plan.id, { coverageId: step.coverageId, planSaved: true }),
    );
    setStep({ kind: 'result' });
  }
  if (!successor) return { result: null, dialogs: null, formOpen: true };
  return {
    result: (
      <RenewalResult
        renewals={renewals}
        progress={progress}
        isPending={isPending}
        renew={renew}
        error={error}
        onLeave={onLeave}
      />
    ),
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

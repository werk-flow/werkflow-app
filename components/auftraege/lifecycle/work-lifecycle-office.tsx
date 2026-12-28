import { Check, History, ListChecks, Play, RotateCw } from 'lucide-react';
import type { ReactElement } from 'react';
import type { JobStatus } from '@/lib/jobs/types';
import type { RecordAction } from '@/components/shared/record-actions';
import { RecordNextStep } from '@/components/shared/record-groups';
import { InlinePending } from '@/components/ui/inline-pending';
import {
  workTransitionActionLabel,
  type WorkExecutionState,
  type WorkLifecycleSnapshot,
  type workNextStep,
} from '@/lib/work-lifecycle/types';
import type { WorkLifecycleDialogOpener } from './work-lifecycle-dialog-state';
import { failingCompletionGates } from './work-lifecycle-completion-gates';
import { workStatusBadges } from './work-lifecycle-status';

export type OfficeRecord = {
  overview: ReactElement;
  status?: ReactElement;
  history?: ReactElement;
};

export type JobSteps = {
  status: JobStatus;
  record?: (parts: OfficeRecord) => ReactElement;
  plan: RecordAction;
  assign: RecordAction;
  handover?: RecordAction & { href: string; summary: (promoted: boolean) => ReactElement };
  details: string;
};

export type ProjectSteps = {
  firstJob: RecordAction | null;
  record: (parts: OfficeRecord & { controls?: ReactElement; firstJobPromoted?: boolean }) => ReactElement;
};

export type OfficeStep = {
  projectSteps?: ProjectSteps | undefined;
  step: ReturnType<typeof workNextStep>;
  jobSteps: JobSteps | undefined;
  blockingCount: number;
};

type OfficeControls = {
  office: OfficeStep;
  snapshot: WorkLifecycleSnapshot;
  transitions: readonly WorkExecutionState[];
  pendingState: WorkExecutionState | null;
  openDialog: WorkLifecycleDialogOpener;
  rowBusy: { isBusy: (id: string) => boolean };
  canStart: boolean;
  parking: WorkLifecycleSnapshot['blockers'][number] | undefined;
};

type Recommendation = {
  label: string;
  action?: RecordAction | undefined;
  promoted?: WorkExecutionState;
  unpark?: string;
};

function readinessFailed(snapshot: WorkLifecycleSnapshot) {
  return snapshot.readinessLoadFailed || snapshot.readiness?.dimensions.some((check) => check.loadFailed);
}
function recommendation({
  office: { step, jobSteps, projectSteps },
  snapshot,
  transitions,
  pendingState,
  openDialog,
  rowBusy,
}: OfficeControls): Recommendation {
  const { label } = step;
  if (pendingState) return { label: 'Arbeitsstand wird gespeichert' };
  switch (step.kind) {
    case 'parking':
      return {
        label,
        unpark: step.parking.id,
        action: {
          id: 'unpark',
          label: 'Weiterplanen',
          icon: RotateCw,
          ...openDialog({ type: 'unpark', blocker: step.parking }),
          disabled: rowBusy.isBusy(step.parking.id),
        },
      };
    case 'blocker':
    case 'dependency':
      return {
        label,
        action: { id: 'points', label: 'Offene Punkte prüfen', icon: ListChecks, href: '#offene-punkte' },
      };
    case 'no_visit':
      return { label, action: jobSteps?.plan };
    case 'no_assignees':
      return { label, action: jobSteps?.assign };
    case 'execution_complete':
      return jobSteps?.handover
        ? { label: jobSteps.handover.label, action: jobSteps.handover }
        : { label: 'Ausführung abgeschlossen' };
    case 'handed_over':
      return { label };
    case 'cancelled':
      return {
        label,
        action: { id: 'history', label: 'Verlauf ansehen', icon: History, href: '#arbeitsverlauf' },
      };
    case 'in_progress':
    case 'not_started':
    case 'interrupted': {
      const completing = step.kind === 'in_progress';
      if (!completing && readinessFailed(snapshot)) return { label: 'Einsatzbereitschaft prüfen' };
      if (step.kind === 'not_started' && projectSteps?.firstJob) {
        return { label: projectSteps.firstJob.label, action: projectSteps.firstJob };
      }
      if (completing && failingCompletionGates(snapshot.gates).length)
        return {
          label,
          action: {
            id: 'checks',
            label: 'Offene Punkte prüfen',
            icon: ListChecks,
            href: '#abschlusspruefungen',
          },
        };
      const state = completing ? 'execution_complete' : 'in_progress';
      if (!transitions.includes(state)) return { label };
      return {
        label,
        promoted: state,
        action: {
          id: state,
          label: workTransitionActionLabel(snapshot.executionState, state),
          icon: completing ? Check : Play,
          ...openDialog({ type: 'transition', state }),
        },
      };
    }
  }
}

export function officeWorkStep(props: OfficeControls, readiness: ReactElement) {
  const {
    office: { jobSteps, blockingCount },
    snapshot,
    pendingState,
    canStart,
  } = props;
  const { action, label, promoted, unpark } = recommendation(props);
  const { parking } = props;
  const panel = (
    <div role="region" aria-label="Arbeitsstand" className="space-y-3 wrap-anywhere">
      <RecordNextStep
        step={{ title: 'Nächster Schritt: ' + label, detail: jobSteps?.details, ...(action && { action }) }}
      />
      {unpark && <InlinePending active={props.rowBusy.isBusy(unpark)} label="Blocker wird aktualisiert" />}
      {pendingState && <InlinePending active label="Arbeitsstand wird gespeichert" />}
      {jobSteps?.record && <div className="pt-4">{readiness}</div>}
      {!jobSteps?.record && workStatusBadges({ snapshot, canStart, parking, blockingCount })}
    </div>
  );
  return {
    panel,
    promoted,
    unpark,
    firstJobPromoted: action?.id === 'first-job',
    handoverPromoted: action?.id === 'handover',
  };
}

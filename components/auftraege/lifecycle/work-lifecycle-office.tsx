import { Check, History, ListChecks, Play, RotateCw } from 'lucide-react';
import { cloneElement, type ReactElement, type ReactNode } from 'react';
import type { LiveViewState } from '@/hooks/use-live-view';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { StaleRegion } from '@/components/shared/stale-region';
import { JobStatusPill } from '../job-status-pill';
import type { JobStatus } from '@/lib/jobs/types';
import type { RecordAction } from '@/components/shared/record-actions';
import { RecordNextStep } from '@/components/shared/record-groups';
import { ReadinessStrip, RecordRow } from '@/components/shared/record-rows';
import { SectionTitle } from '@/components/shared/section-title';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { InlinePending } from '@/components/ui/inline-pending';
import { Marker } from '@/components/ui/marker';
import { TextLink } from '@/components/ui/text-link';
import { SectionError } from '@/components/ui/section-error';
import type { ReadinessDimension } from '@/lib/dispatch/types';
import { cn, formatBerlinTime, formatGermanDate } from '@/lib/utils';
import {
  WORK_EXECUTION_LABELS,
  workTransitionActionLabel,
  type WorkExecutionState,
  type WorkLifecycleSnapshot,
  type workNextStep,
} from '@/lib/work-lifecycle/types';
import type { WorkLifecycleDialogOpener } from './work-lifecycle-dialog-state';
import { failingCompletionGates } from './work-lifecycle-completion-gates';
import { SCHEDULE_PLACEHOLDER } from './work-lifecycle-empty';
import { completionChecks, NO_HISTORY } from './work-lifecycle-gates-history';
import { checkDetails, READINESS_CHECK_LABELS, workStatusBadges } from './work-lifecycle-status';

export type OfficeRecord = {
  overview: ReactElement;
  status?: ReactElement;
  /** The missing quantities, for a place that never moves the visit. */
  shortage?: ReactElement | undefined;
  history?: ReactElement;
};

export type JobSteps = {
  status: JobStatus;
  record: (parts: OfficeRecord) => ReactElement;
  plan: RecordAction;
  assign: RecordAction;
  /** Missing while the Übergabe is outdated or unread: it may have moved on, so it is no next step. */
  handover?: RecordAction;
  handoverSummary?: (promoted: boolean) => ReactElement;
  details: string;
};

export type ProjectSteps = {
  firstJob: RecordAction | null;
  handover: RecordAction | null;
  record: (parts: OfficeRecord & { controls?: ReactElement; promotedAction?: string }) => ReactElement;
};

export type OfficeStep = {
  projectSteps?: ProjectSteps | undefined;
  step: ReturnType<typeof workNextStep>;
  jobSteps?: JobSteps;
  blockingCount: number;
};

type OfficeControls = {
  office: OfficeStep;
  snapshot: WorkLifecycleSnapshot;
  view: { isStale: boolean };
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

/** Whether the readiness is unread or outdated, so nobody may be advised to start on it. */
function readinessUnknown({ snapshot, view }: Pick<OfficeControls, 'snapshot' | 'view'>): boolean {
  if (view.isStale || snapshot.readinessLoadFailed) return true;
  return snapshot.readiness?.dimensions.some((check) => check.loadFailed) ?? false;
}

function recommendation({
  office: { step, jobSteps, projectSteps },
  snapshot,
  view,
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
    case 'execution_complete': {
      // An outdated state may have been reopened, so it recommends no Übergabe.
      const action = view.isStale ? undefined : (jobSteps?.handover ?? projectSteps?.handover);
      return action ? { label: action.label, action } : { label: 'Ausführung abgeschlossen' };
    }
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
      if (!completing && readinessUnknown({ snapshot, view })) return { label: 'Einsatzbereitschaft prüfen' };
      if (step.kind === 'not_started' && projectSteps?.firstJob) {
        return { label: projectSteps.firstJob.label, action: projectSteps.firstJob };
      }
      // An outdated state may have moved on, so it recommends nothing but a look at it.
      if (view.isStale) return { label: 'Arbeitsstand prüfen' };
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

function officeWorkStep(
  props: OfficeControls,
  readiness: ReactElement<{ officeChecks: typeof officeChecks }>,
) {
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
        step={{
          title: 'Nächster Schritt: ' + label,
          detail: jobSteps && (
            <div className="grid">
              <span className="invisible col-start-1 row-start-1">{SCHEDULE_PLACEHOLDER}</span>
              <span className="col-start-1 row-start-1">{jobSteps.details}</span>
            </div>
          ),
          ...(action && { action }),
        }}
      />
      {unpark && <InlinePending active={props.rowBusy.isBusy(unpark)} label="Blocker wird aktualisiert" />}
      {pendingState && <InlinePending active label="Arbeitsstand wird gespeichert" />}
      {jobSteps && (
        <div className="pt-3.5 @4xl/detail:pt-4.5">
          {cloneElement(readiness, { officeChecks: recordChecks })}
        </div>
      )}
      {!jobSteps && workStatusBadges({ snapshot, canStart, parking, blockingCount })}
    </div>
  );
  return {
    panel,
    promoted,
    unpark,
    actionId: action?.id,
  };
}

// Only standalone jobs put readiness inside the next-step panel. Project jobs keep their own layout.
function recordChecks(dimensions: ReadinessDimension[], onRetry: () => Promise<unknown>) {
  return officeChecks(dimensions, onRetry, true);
}

function officeChecks(dimensions: ReadinessDimension[], onRetry: () => Promise<unknown>, record = false) {
  const fulfilled = dimensions.filter((check) => check.state === 'ok').length;
  return (
    <div>
      <ReadinessStrip
        families={dimensions.map((check) =>
          check.state === 'ok' ? 'done' : check.state === 'warning' ? 'waiting' : 'open',
        )}
      >
        {fulfilled} von {dimensions.length} erfüllt
      </ReadinessStrip>
      <div className="grid gap-2.5 gap-x-5 lg:grid-cols-3">
        {dimensions.map((check) => officeCheck(check, onRetry, record))}
      </div>
      {record && dimensions.map(warningDetails)}
    </div>
  );
}

// A live shortage removes both the link and its destination. Check focus before removal,
// then look for the replacement in the same record once React has committed both sections.
function retainStockFocus(node: HTMLElement | null) {
  if (!node) return;
  return () => {
    if (document.activeElement !== node) return;
    const body = node.closest('[data-page-body]');
    queueMicrotask(() => {
      if (node.isConnected || document.activeElement !== document.body) return;
      const replacement = body?.querySelector<HTMLElement>('[data-stock-check]');
      replacement?.focus({ preventScroll: true });
      if (replacement?.matches(':focus')) replacement.scrollIntoView({ block: 'center' });
    });
  };
}

// Material warnings can list many quantities, so they stand in their own section (`stockSection`).
function warningDetails(check: ReadinessDimension) {
  if (check.state !== 'warning' || check.loadFailed || check.key === 'material') return null;
  return (
    <div key={check.key} className="mt-3 space-y-1 text-action wrap-anywhere">
      <p className="font-medium">{check.label}</p>
      {checkDetails(check).map((detail) => (
        <p key={detail}>{detail}</p>
      ))}
    </div>
  );
}

// Keep short facts inline. A shortage and a successful stock check with a whole list of quantities get
// their own section. The marker always uses the returned state.
function hasStockBreakdown(check: ReadinessDimension) {
  if (check.key !== 'material' || check.loadFailed) return false;
  if (check.state === 'warning') return true;
  return check.state === 'ok' && (check.details.length > 1 || (check.details[0]?.length ?? 0) > 32);
}

function stockSection(stock: ReadinessDimension, className?: string) {
  return (
    <section
      ref={retainStockFocus}
      id="materialpruefung"
      tabIndex={-1}
      aria-labelledby="materialpruefung-titel"
      className={cn('scroll-mt-28 space-y-2 text-action wrap-anywhere', className)}
    >
      <SectionTitle as="h2" id="materialpruefung-titel" className="text-foreground">
        {stock.label}
      </SectionTitle>
      {(stock.state === 'warning' ? checkDetails(stock) : stock.details).map((detail, index) => (
        <p key={index}>{detail}</p>
      ))}
    </section>
  );
}

function officeCheck(check: ReadinessDimension, onRetry: () => Promise<unknown>, record: boolean) {
  if (check.loadFailed) {
    return <SectionError key={check.key} title={check.details[0] ?? check.label} onRetry={onRetry} />;
  }
  const unknown = check.state === 'unknown';
  // Travel and tools have no further fact when unassessed. Other checks can name a missing plan or site.
  const unassessed = unknown && (check.key === 'travel' || check.key === 'tools');
  const state = READINESS_CHECK_LABELS[check.state];
  const breakdown = record && hasStockBreakdown(check);
  const showState = breakdown || unassessed || (record && check.state === 'warning');
  const details = showState ? [state] : checkDetails(check);
  const detailClass = cn(
    'font-normal',
    record ? 'ml-1.75 text-right' : 'block',
    (!record || check.state !== 'warning') && 'text-muted-foreground',
  );
  const words = (
    <span className={record ? 'flex flex-1 justify-between lg:block' : undefined}>
      {breakdown ? (
        <TextLink ref={retainStockFocus} data-stock-check="" className="wrap-normal" href="#materialpruefung">
          {check.label}
        </TextLink>
      ) : record ? (
        <span className="wrap-normal">{check.label}</span>
      ) : (
        check.label
      )}
      {!showState && <span className="sr-only">{state}</span>}
      {details.map((detail) => (
        <span key={detail} className={detailClass}>
          {detail}
        </span>
      ))}
    </span>
  );
  return (
    <div key={check.key} className={cn('min-w-0 wrap-anywhere', record && 'grid')}>
      {unknown ? (
        <Marker family="open" wrap>
          {words}
        </Marker>
      ) : (
        <Marker
          name={check.state === 'ok' ? 'fulfilled' : check.key === 'material' ? 'material' : 'review'}
          wrap
        >
          {words}
        </Marker>
      )}
    </div>
  );
}

/** A jump must land on the open checks even after someone closed the disclosure. */
function officeCompletion(snapshot: WorkLifecycleSnapshot, separateHistory: boolean) {
  const { gates } = snapshot;
  const checks = completionChecks(
    snapshot,
    [
      ...(gates.reopenedInstructionPredecessors > 0
        ? [
            {
              key: 'reopenedInstructionPredecessors' as const,
              text:
                gates.reopenedInstructionPredecessors === 1
                  ? '1 wieder geöffneter Vorgänger'
                  : `${gates.reopenedInstructionPredecessors} wieder geöffnete Vorgänger`,
            },
          ]
        : []),
      ...(gates.openBlockers > 0
        ? [
            {
              key: 'openBlockers' as const,
              text: gates.openBlockers === 1 ? '1 offener Blocker' : `${gates.openBlockers} offene Blocker`,
            },
          ]
        : []),
    ],
    snapshot.executionState === 'in_progress' ? failingCompletionGates(gates) : [],
  );
  return (
    <>
      {checks.open.length > 0 && (
        <section
          id="abschlusspruefungen"
          tabIndex={-1}
          aria-label="Vor dem Abschließen offen"
          className="scroll-mt-28 space-y-1 text-sm"
        >
          {checks.open}
        </section>
      )}
      <FormDisclosure label="Abschlussprüfungen">{checks.rest}</FormDisclosure>
      {!separateHistory && officeHistory(snapshot)}
    </>
  );
}

function officeHistory(snapshot: WorkLifecycleSnapshot) {
  return (
    <section id="arbeitsverlauf" tabIndex={-1} className="scroll-mt-28 space-y-2">
      <SectionTitle as="h2" className="text-foreground">
        Verlauf
      </SectionTitle>
      <div className="divide-y">
        {snapshot.history.length === 0
          ? NO_HISTORY
          : snapshot.history.map((event) => (
              <RecordRow
                key={event.id}
                kind="history"
                date={formatGermanDate(event.created_at)}
                time={formatBerlinTime(event.created_at)}
                dateTime={event.created_at}
              >
                {event.to_state ? WORK_EXECUTION_LABELS[event.to_state] : 'Automatische Ableitung'}
                {event.reason && <p className="text-muted-foreground">{event.reason}</p>}
              </RecordRow>
            ))}
      </div>
    </section>
  );
}

type RecordView = Pick<LiveViewState<WorkLifecycleSnapshot>, 'isStale' | 'replace'> & {
  staleNotice: string | null;
};

function recordHistory(snapshot: WorkLifecycleSnapshot, view: RecordView, stock?: ReactNode) {
  return (
    <StaleRegion stale={view.isStale} onRetry={view.replace} notice={view.staleNotice}>
      {stock}
      {officeHistory(snapshot)}
    </StaleRegion>
  );
}

/** One live read owns the record's header, next action and history, including on the server. */
function recordParts(
  overview: ReactElement,
  header: Parameters<typeof workStatusBadges>[0] & { pendingState: WorkExecutionState | null },
  view: RecordView,
  status: JobStatus,
): OfficeRecord {
  const { snapshot, pendingState } = header;
  const executionState = snapshot.isLegacy && !pendingState ? null : snapshot.executionState;
  const stock = snapshot.readinessLoadFailed
    ? undefined
    : snapshot.readiness?.dimensions.find(hasStockBreakdown);
  const badges = workStatusBadges({
    ...header,
    record: <JobStatusPill job={{ status, executionState }} />,
  });
  return {
    overview,
    status: (
      <StaleRegion stale={view.isStale} onRetry={view.replace} notice={null}>
        <div data-job-state="" {...unconfirmedMarker(pendingState !== null)}>
          {badges}
        </div>
      </StaleRegion>
    ),
    // Below the visit and above the material it is about: a live shortage must not push the visit down.
    shortage:
      stock?.state === 'warning' ? (
        <StaleRegion stale={view.isStale} onRetry={view.replace} notice={null}>
          {stockSection(stock)}
        </StaleRegion>
      ) : undefined,
    history: recordHistory(snapshot, view, stock?.state === 'ok' && stockSection(stock, 'mb-6')),
  };
}

/**
 * What only the office's job and project pages draw. Each page hands it to the card: the worker's phone
 * preloads the card, so a static import there would put it into every field cold start.
 */
export const OFFICE_WORK = {
  step: officeWorkStep,
  checks: officeChecks,
  completion: officeCompletion,
  history: recordHistory,
  recordParts,
};
export type OfficeWork = typeof OFFICE_WORK;

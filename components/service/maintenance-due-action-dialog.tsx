'use client';

import type { ReactElement } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-body';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { DurationHoursInput } from '@/components/ui/duration-hours-input';
import { ErrorText } from '@/components/ui/error-text';
import { SectionError } from '@/components/ui/section-error';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { TimeInput } from '@/components/ui/time-input';
import {
  MAINTENANCE_MISSED_VISIT_REASONS,
  MAINTENANCE_MISSED_VISIT_REASON_LABELS,
  MAINTENANCE_SCOPE_OUTCOMES,
  MAINTENANCE_SCOPE_OUTCOME_LABELS,
  type MaintenanceDueItem,
} from '@/lib/maintenance/types';
import { useJobEntityOptions, type JobEntityOptionsState } from '@/hooks/use-job-entity-options';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import type { MaintenanceDueActionKind } from '@/lib/maintenance/due-action-fields';
import { keepFocusOffSubmit } from '@/lib/ui/submit-focus';
import { useMaintenanceDueAction, type MaintenanceDueActionController } from './use-maintenance-due-action';
import { useFocusAfterRetry } from './maintenance-dialog-focus';
import { DueNextActionFields, type NextActionOwners } from './maintenance-due-next-action';
import { formatGermanDate, parseIsoLocalDate } from '@/lib/utils';

const EVIDENCE_LIST_CLASS = 'space-y-2';
const EVIDENCE_ROW_CLASS = 'flex min-h-11 items-center gap-2.5 text-action';
const EVIDENCE_LOADING = 'Arbeitsnachweise werden geladen.';

type DueActionFieldsProps = { controller: MaintenanceDueActionController };

// Every action kind once, in the order of the list.
const DUE_ACTION_LABELS = {
  create_visit: 'Wartungsauftrag anlegen',
  schedule: 'Termin im Kalender planen',
  complete: 'Wartung abschließen',
  visit_missed: 'Besuch hat nicht stattgefunden',
  link_service_case: 'Reaktiven Servicefall verknüpfen',
  skipped: 'Fälligkeit überspringen',
  cancelled: 'Fälligkeit absagen',
  superseded: 'Durch andere Fälligkeit ersetzen',
} satisfies Record<MaintenanceDueActionKind, string>;

function isDueActionKind(value: string): value is MaintenanceDueActionKind {
  return Object.hasOwn(DUE_ACTION_LABELS, value);
}

function isActionOffered(kind: MaintenanceDueActionKind, due: MaintenanceDueItem): boolean {
  if (kind === 'create_visit') return due.status === 'open';
  if (kind === 'schedule') return due.status === 'visit_created' && !due.planningOccurrenceId;
  return (kind !== 'complete' && kind !== 'visit_missed') || due.status === 'visit_created';
}

function DueActionSelect({
  controller,
  due,
}: DueActionFieldsProps & {
  due: MaintenanceDueItem;
}): ReactElement {
  const offered = Object.keys(DUE_ACTION_LABELS)
    .filter(isDueActionKind)
    .filter((kind) => isActionOffered(kind, due));
  return (
    <Field density="form" label="Aktion" htmlFor="due-action">
      <Select
        value={controller.action}
        onValueChange={(value) => {
          if (isDueActionKind(value)) controller.setAction(value);
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {/* The answer of a running save is about its action. The trigger stays enabled, as it holds the focus. */}
          {offered.map((kind) => (
            <SelectItem key={kind} value={kind} disabled={controller.isPending}>
              {DUE_ACTION_LABELS[kind]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function DueScheduleFields({ controller }: DueActionFieldsProps): ReactElement {
  const { date, setDate, time, setTime, durationHours, setDurationHours, fieldErrors } = controller;
  return (
    <>
      <FormPair>
        <Field density="form" label="Datum" htmlFor="due-date" required error={fieldErrors.date}>
          <DatePicker
            ariaLabel="Datum"
            value={parseIsoLocalDate(date)}
            onChange={(value) => setDate(value ? formatBerlinLocalDate(value) : '')}
          />
        </Field>
        <Field density="form" label="Uhrzeit" htmlFor="due-time" required>
          <TimeInput value={time} onChange={setTime} />
        </Field>
      </FormPair>
      <Field
        density="form"
        label="Dauer (Stunden)"
        htmlFor="due-duration"
        required
        error={fieldErrors.durationHours}
      >
        <DurationHoursInput id="due-duration" value={durationHours} onChange={setDurationHours} />
      </Field>
    </>
  );
}

function DueCompletionFields({ controller }: DueActionFieldsProps): ReactElement {
  const { scopeOutcome, setScopeOutcome, completedOn, setCompletedOn, fieldErrors } = controller;
  return (
    <FormPair>
      <Field density="form" label="Ergebnis" htmlFor="due-outcome">
        <Select
          value={scopeOutcome}
          onValueChange={(value) => {
            const outcome = MAINTENANCE_SCOPE_OUTCOMES.find((candidate) => candidate === value);
            if (outcome) setScopeOutcome(outcome);
          }}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {MAINTENANCE_SCOPE_OUTCOMES.map((value) => (
              <SelectItem key={value} value={value}>
                {MAINTENANCE_SCOPE_OUTCOME_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field
        density="form"
        label="Abgeschlossen am"
        htmlFor="due-completed"
        required
        error={fieldErrors.completedOn}
      >
        <DatePicker
          ariaLabel="Abgeschlossen am"
          value={parseIsoLocalDate(completedOn)}
          onChange={(value) => setCompletedOn(value ? formatBerlinLocalDate(value) : '')}
        />
      </Field>
    </FormPair>
  );
}

/** One revision per row; the first checkbox takes the focus when the choice is missing or refused. */
function DueEvidenceRows({ controller }: DueActionFieldsProps): ReactElement {
  const { evidence, evidenceIds, setEvidenceIds, fieldErrors } = controller;
  const error = fieldErrors.evidenceIds;
  return (
    <>
      <ErrorText field id="due-evidence-error">
        {error}
      </ErrorText>
      <div className={EVIDENCE_LIST_CLASS}>
        {evidence.map((option, index) => (
          <label key={option.revisionId} className={EVIDENCE_ROW_CLASS}>
            <Checkbox
              id={index === 0 ? 'due-evidence' : undefined}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'due-evidence-error' : undefined}
              checked={evidenceIds.includes(option.revisionId)}
              onCheckedChange={(checked) =>
                setEvidenceIds((ids) =>
                  checked ? [...ids, option.revisionId] : ids.filter((id) => id !== option.revisionId),
                )
              }
            />
            <span className="min-w-0 wrap-anywhere">
              {option.title} · Revision {option.revisionNumber}
            </span>
          </label>
        ))}
      </div>
    </>
  );
}

/** The job has nothing to tick, so a refused completion repeats this as the error and focuses it. */
function MissingEvidenceHint({ refused }: { refused: boolean }): ReactElement {
  const hint = 'Für diesen Auftrag liegt noch kein versionierter Arbeitsnachweis vor.';
  return (
    <div id="due-evidence" tabIndex={-1}>
      {refused ? (
        <ErrorText field className="mt-0">
          {hint}
        </ErrorText>
      ) : (
        <p role="status" className="text-sm text-warning-text">
          {hint}
        </p>
      )}
    </div>
  );
}

// Stays in this file: lib/ui/contextual-documents-layout.test.ts pins both
// evidence classes to the loading and the loaded list here.
function DueEvidenceFieldset({ controller }: DueActionFieldsProps): ReactElement {
  const { evidence, isEvidenceLoading, evidenceFailure, evidenceRetryRef, fieldErrors } = controller;
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-action font-medium">Versionierte Arbeitsnachweise</legend>
      {evidenceFailure ? (
        <SectionError failure={evidenceFailure} retryRef={evidenceRetryRef} />
      ) : isEvidenceLoading ? (
        <div className={EVIDENCE_LIST_CLASS} role="status" aria-busy="true">
          <span className="sr-only">{EVIDENCE_LOADING}</span>
          {[0, 1].map((index) => (
            <div key={index} className={EVIDENCE_ROW_CLASS} aria-hidden="true">
              <Skeleton className="size-4 shrink-0" />
              <Skeleton className="h-5 w-2/3" />
            </div>
          ))}
        </div>
      ) : evidence.length ? (
        <DueEvidenceRows controller={controller} />
      ) : (
        <MissingEvidenceHint refused={Boolean(fieldErrors.evidenceIds)} />
      )}
    </fieldset>
  );
}

/** The reason of a visit that did not happen; the item returns to the open list. */
function DueVisitMissedFields({ controller }: DueActionFieldsProps): ReactElement {
  return (
    <Field
      density="form"
      label="Grund"
      htmlFor="due-missed-reason"
      description="Die Fälligkeit ist danach wieder offen und behält ihr Fälligkeitsdatum. Der Auftrag bleibt bestehen und steht im Verlauf. Lege dann einen neuen Besuch an."
    >
      <Select
        value={controller.missedReason}
        onValueChange={(value) => {
          const reason = MAINTENANCE_MISSED_VISIT_REASONS.find((candidate) => candidate === value);
          if (reason) controller.setMissedReason(reason);
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MAINTENANCE_MISSED_VISIT_REASONS.map((value) => (
            <SelectItem key={value} value={value}>
              {MAINTENANCE_MISSED_VISIT_REASON_LABELS[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function DueServiceCaseField({
  controller,
  caseSearch,
}: DueActionFieldsProps & { caseSearch: JobEntityOptionsState }): ReactElement {
  return (
    <Field
      density="form"
      label="Servicefall"
      htmlFor="maintenance-service-case"
      required
      error={controller.fieldErrors.serviceCaseId}
    >
      <SearchableSelect
        value={controller.serviceCaseId}
        onChange={controller.setServiceCaseId}
        options={caseSearch.options}
        onSearchChange={caseSearch.onSearchChange}
        loading={caseSearch.loading}
        loadFailure={caseSearch.loadFailure}
        onLoadMore={caseSearch.onLoadMore}
        placeholder="Servicefall suchen"
        emptyMessage="Kein passender Servicefall gefunden"
      />
    </Field>
  );
}

function DueReasonField({ controller }: DueActionFieldsProps): ReactElement {
  const { reasonRequired } = controller;
  return (
    <Field
      density="form"
      label={reasonRequired ? 'Begründung' : 'Notiz (optional)'}
      htmlFor="due-reason"
      required={reasonRequired}
      error={controller.fieldErrors.reason}
    >
      <Textarea
        maxLength={1000}
        value={controller.reason}
        onChange={(event) => controller.setReason(event.target.value)}
      />
    </Field>
  );
}

type DueActionSectionProps = {
  due: MaintenanceDueItem;
  owners: NextActionOwners;
  caseSearch: JobEntityOptionsState;
};

/** The chosen action's fields. An unfinished visit puts its Mängel into a section of their own. */
function dueActionSections(
  controller: MaintenanceDueActionController,
  { due, owners, caseSearch }: DueActionSectionProps,
) {
  const { action, scopeOutcome, showReason } = controller;
  const unfinished = action === 'complete' && scopeOutcome !== 'complete';
  const proof = (
    <>
      {action === 'complete' && <DueEvidenceFieldset controller={controller} />}
      {showReason && <DueReasonField controller={controller} />}
    </>
  );
  const chosen = (
    <>
      <DueActionSelect controller={controller} due={due} />
      {action === 'schedule' && <DueScheduleFields controller={controller} />}
      {action === 'complete' && <DueCompletionFields controller={controller} />}
      {action === 'visit_missed' && <DueVisitMissedFields controller={controller} />}
      {action === 'link_service_case' && (
        <DueServiceCaseField controller={controller} caseSearch={caseSearch} />
      )}
      {!unfinished && proof}
    </>
  );
  if (!unfinished) return [{ fields: chosen }];
  return [
    { fields: chosen },
    {
      title: 'Mängel und nächster Schritt',
      fields: <DueNextActionFields controller={controller} owners={owners} />,
    },
    { fields: proof },
  ];
}

export function MaintenanceDueActionDialog({
  open,
  onOpenChange,
  due,
  defaultAction,
  plannedDurationMinutes,
  currentActorId,
  owners,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  due: MaintenanceDueItem;
  defaultAction: MaintenanceDueActionKind;
  plannedDurationMinutes: number;
  /** The completing manager, the default owner of a next step. */
  currentActorId: string;
  /** Who may own a next step: the organization's Admin and Büro members. */
  owners: NextActionOwners;
  /** Settled by the caller (a live-view refresh) instead of a route refresh. */
  onSaved?: () => void;
}): ReactElement {
  const controller = useMaintenanceDueAction({
    open,
    onOpenChange,
    due,
    defaultAction,
    plannedDurationMinutes,
    currentActorId,
    onSaved,
  });
  const { action, isPending } = controller;
  // The service cases of the due item's customer and site, searched on the server.
  const caseSearch = useJobEntityOptions(
    { kind: 'service-cases', clientId: due.clientId, siteId: due.siteId },
    controller.serviceCaseId ? [controller.serviceCaseId] : [],
  );
  useFocusAfterRetry(owners === null, () => document.getElementById('due-next-action-owner'));

  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Fälligkeit bearbeiten"
      description={`${due.planNumber} · fällig am ${formatGermanDate(due.dueDate)}`}
      showDescriptionOnPhone
      size="form"
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: dueActionSections(controller, { due, owners, caseSearch }),
          onSubmit(event) {
            controller.submit();
            keepFocusOffSubmit(event.currentTarget, action === 'complete' ? 'due-evidence' : 'due-action');
          },
          submit: {
            label: 'Aktion ausführen',
            pending: isPending,
            ...(action === 'complete' && controller.isEvidenceLoading && { blockedReason: EVIDENCE_LOADING }),
          },
          error: controller.error,
        },
      }}
    />
  );
}

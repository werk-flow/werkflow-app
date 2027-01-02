'use client';
import { ANSWER_LOST, ASSIGNEE_UNAVAILABLE, describeFailure } from '@werkflow/copy/action-messages';
import { focusFirstInvalidField, REASON_MIN_3_MESSAGE } from '@/lib/ui/field-validation';

import { useEffect, useState, type ReactElement } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { useBanner } from '@/components/ui/banner';
import { DateTimeField } from '@/components/ui/date-time-field';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import type { CreateAttemptKeys } from '@/hooks/use-payload-attempt-key';
import { useServerAction } from '@/hooks/use-server-action';
import { createCustomerFollowUp } from '@/lib/customer-relationships/actions';
import { parseBerlinDateTimeInput, tomorrowMorningInBerlin } from '@werkflow/domain/berlin';
import { linkServiceCaseRelation } from '@/lib/service-cases/actions';
import {
  SERVICE_CASE_RELATION_LABELS,
  SERVICE_CASE_RELATION_TYPES,
  type ServiceCaseDetailWorkspace,
  type ServiceCaseEvidenceOption,
  type ServiceCaseRelationType,
} from '@/lib/service-cases/types';
import { WORK_ARTIFACT_KIND_LABELS } from '@/lib/work-artifacts/types';
import { serviceCaseForm } from './service-case-form-sections';

const RELATION_ERRORS = {
  service_case_stale_version:
    'Der Servicefall wurde inzwischen geändert. Prüfe den aktuellen Stand und versuche es erneut.',
  service_case_relation_cycle: 'Diese Verknüpfung würde einen widersprüchlichen Kreis erzeugen.',
};

type RelationDialogProps = {
  workspace: ServiceCaseDetailWorkspace;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after success so the section settles through the live read. */
  onSaved: () => void;
};

/** The related case, the relation and its reason, with the case search and the link. */
function useRelationForm({ workspace, onOpenChange, onSaved }: Omit<RelationDialogProps, 'open'>) {
  const [relatedId, setRelatedId] = useState('');
  const [relationType, setRelationType] = useState<ServiceCaseRelationType>('related');
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<{
    message: string;
    relatedId?: string;
    relationType?: ServiceCaseRelationType;
  } | null>(null);
  // Other cases of the same customer, searched on the server; the case itself is no choice.
  const caseSearch = useJobEntityOptions(
    { kind: 'service-cases', clientId: workspace.serviceCase.clientId },
    relatedId ? [relatedId] : [],
  );
  const caseOptions = caseSearch.options.filter((option) => option.value !== workspace.serviceCase.id);
  const { run, isPending } = useServerAction(async () => {
    setFailure(null);
    const result = await linkServiceCaseRelation({
      serviceCaseId: workspace.serviceCase.id,
      relatedServiceCaseId: relatedId,
      relationType,
      expectedVersion: workspace.serviceCase.version,
      reason,
      idempotencyKey: crypto.randomUUID(),
    }).catch(() => null);
    if (!result?.success) {
      const code = result?.error ?? 'unexpected_error';
      const message = describeFailure(
        code,
        RELATION_ERRORS,
        'Der Zusammenhang konnte nicht verknüpft werden.',
      );
      if (code === 'service_case_relation_cycle') setFailure({ message, relatedId, relationType });
      else if (code === 'service_case_relation_mismatch' || code === 'service_case_related_not_found')
        setFailure({ message, relatedId });
      else setFailure({ message });
      return;
    }
    onOpenChange(false);
    onSaved();
  });
  const [attempted, setAttempted] = useState(false);
  const caseError =
    failure?.relatedId === relatedId && (!failure.relationType || failure.relationType === relationType)
      ? failure.message
      : undefined;
  useEffect(() => {
    if (caseError) focusFirstInvalidField({ 'relation-case': caseError });
  }, [caseError]);
  const fieldErrors = {
    'relation-case': relatedId ? undefined : 'Bitte wähle einen Servicefall.',
    'relation-reason': reason.trim().length < 3 ? REASON_MIN_3_MESSAGE : undefined,
  };
  return {
    relatedId,
    setRelatedId,
    relationType,
    setRelationType,
    reason,
    setReason,
    caseError,
    error: failure && !failure.relatedId ? failure.message : null,
    caseSearch,
    caseOptions,
    run,
    isPending,
    attempted,
    setAttempted,
    fieldErrors,
  };
}

function RelationCaseField({ form }: { form: ReturnType<typeof useRelationForm> }): ReactElement {
  const { relatedId, setRelatedId, caseOptions, caseSearch, attempted, fieldErrors } = form;
  return (
    <Field
      density="form"
      label="Servicefall"
      htmlFor="relation-case"
      required
      error={attempted ? (fieldErrors['relation-case'] ?? form.caseError) : undefined}
    >
      <SearchableSelect
        value={relatedId}
        onChange={setRelatedId}
        options={caseOptions}
        onSearchChange={caseSearch.onSearchChange}
        loading={caseSearch.loading}
        loadFailure={caseSearch.loadFailure}
        onLoadMore={caseSearch.onLoadMore}
        placeholder="Servicefall suchen"
        searchPlaceholder="Fallnummer oder Kurzbeschreibung…"
        emptyMessage="Kein weiterer Servicefall dieses Kunden gefunden"
      />
    </Field>
  );
}

function RelationTypeField({
  value,
  onChange,
}: {
  value: ServiceCaseRelationType;
  onChange: (relationType: ServiceCaseRelationType) => void;
}): ReactElement {
  return (
    <Field density="form" label="Beziehung" htmlFor="relation-type">
      <Select
        value={value}
        onValueChange={(selected) => {
          const relationType = SERVICE_CASE_RELATION_TYPES.find((candidate) => candidate === selected);
          if (relationType) onChange(relationType);
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SERVICE_CASE_RELATION_TYPES.map((relationType) => (
            <SelectItem key={relationType} value={relationType}>
              {SERVICE_CASE_RELATION_LABELS[relationType]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function RelationDialog({
  workspace,
  open,
  onOpenChange,
  onSaved,
}: RelationDialogProps): ReactElement {
  const form = useRelationForm({ workspace, onOpenChange, onSaved });
  const { relationType, setRelationType, reason, setReason, error, isPending, run } = form;
  const { attempted, setAttempted, fieldErrors } = form;
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Servicefälle verknüpfen"
      size="form"
      description="Beide Fälle bleiben eigenständig und vollständig nachvollziehbar."
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: serviceCaseForm({
          fields: (
            <>
              <FormPair>
                <RelationCaseField form={form} />
                <RelationTypeField value={relationType} onChange={setRelationType} />
              </FormPair>
              <Field
                density="form"
                label="Begründung"
                htmlFor="relation-reason"
                required
                error={attempted ? fieldErrors['relation-reason'] : undefined}
              >
                <Input maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} />
              </Field>
            </>
          ),
          retryField: 'relation-case',
          onSubmit: () => {
            setAttempted(true);
            if (focusFirstInvalidField(fieldErrors)) return;
            void run();
          },
          submit: { label: 'Verknüpfen', pending: isPending },
          error,
        }),
      }}
    />
  );
}

export type ServiceCaseEvidenceFailure = { message: string; revisionId?: string };

/**
 * Picks the exact evidence version. The owner (`ServiceCaseEvidenceLink`)
 * runs the write: the dialog stays open and pending until the server answers,
 * and a refusal shows here, beside the submit.
 */
export function ServiceCaseEvidenceDialog({
  options,
  open,
  onOpenChange,
  isPending,
  error,
  onLink,
}: {
  options: ServiceCaseEvidenceOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isPending: boolean;
  error: ServiceCaseEvidenceFailure | null;
  onLink: (option: ServiceCaseEvidenceOption) => void;
}): ReactElement {
  const [revisionId, setRevisionId] = useState('');
  const [attempted, setAttempted] = useState(false);
  const option = options.find((entry) => entry.revisionId === revisionId);
  const revisionError = option ? undefined : 'Bitte wähle einen Arbeitsnachweis.';
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Arbeitsnachweis verknüpfen"
      size="form"
      description="Verknüpft wird genau diese Version aus dem zugeordneten Auftrag. Der Nachweis wird nicht kopiert."
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: serviceCaseForm({
          fields: (
            <Field
              density="form"
              label="Nachweisversion"
              htmlFor="evidence-revision"
              required
              error={attempted ? revisionError : undefined}
            >
              <SearchableSelect
                value={option?.revisionId ?? ''}
                onChange={setRevisionId}
                options={options.map((option) => ({
                  value: option.revisionId,
                  label: `${option.title} · ${WORK_ARTIFACT_KIND_LABELS[option.kind]} · Version ${option.revisionNumber}`,
                }))}
                placeholder="Arbeitsnachweis suchen"
                emptyMessage="Keine unverknüpfte Version gefunden"
              />
            </Field>
          ),
          retryField: 'evidence-revision',
          onSubmit: () => {
            setAttempted(true);
            if (focusFirstInvalidField({ 'evidence-revision': revisionError }) || !option) return;
            onLink(option);
          },
          submit: { label: 'Verknüpfen', pending: isPending },
          error:
            error && (!error.revisionId || error.revisionId === option?.revisionId) ? error.message : null,
        }),
      }}
    />
  );
}

type FollowUpDialogProps = {
  /** Kept by the page, so a save repeated after closing the dialog is still the same attempt. */
  attempt: CreateAttemptKeys;
  workspace: ServiceCaseDetailWorkspace;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** The follow-up's fields, their errors after a first submit, and the create. */
function useServiceCaseFollowUpForm({ attempt, workspace, onOpenChange }: Omit<FollowUpDialogProps, 'open'>) {
  const currentOwner = workspace.followUpOwners.find((owner) => owner.userId === workspace.currentActorId);
  const [title, setTitle] = useState(`Servicefall ${workspace.serviceCase.caseNumber} nachfassen`);
  const [note, setNote] = useState('');
  const [ownerUserId, setOwnerUserId] = useState(currentOwner?.userId ?? '');
  const [dueAt, setDueAt] = useState(() => tomorrowMorningInBerlin());
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(async () => {
    const dueDate = parseBerlinDateTimeInput(dueAt);
    if (!dueDate) return;
    const { clientId } = workspace.serviceCase;
    const input = {
      title,
      note,
      ownerUserId,
      dueAt: dueDate.toISOString(),
      sourceType: 'service_case',
      sourceId: workspace.serviceCase.id,
    } as const;
    const payload = JSON.stringify({ clientId, input });
    const key = attempt.keyFor(payload);
    const result = await createCustomerFollowUp(clientId, input, key).catch(() => null);
    if (!result?.success) {
      setError(
        result
          ? describeFailure(
              result.error,
              { owner_not_found: ASSIGNEE_UNAVAILABLE },
              'Die Nachfassaktion konnte nicht angelegt werden.',
            )
          : ANSWER_LOST,
      );
      return;
    }
    attempt.answered(payload);
    onOpenChange(false);
    // The follow-up lives under Aufgaben, not on this page: the banner is the
    // only confirmation the user gets here.
    showBanner({ variant: 'success', message: 'Nachfassaktion wurde angelegt.' });
  });
  const errors = {
    'service-follow-up-title': title.trim() ? undefined : 'Bitte gib einen Titel ein.',
    'service-follow-up-owner': ownerUserId ? undefined : 'Bitte wähle eine zuständige Person.',
    'service-follow-up-due-date': parseBerlinDateTimeInput(dueAt)
      ? undefined
      : 'Bitte gib eine Fälligkeit an.',
  };
  const titleError = attempted ? errors['service-follow-up-title'] : undefined;
  const ownerError = attempted ? errors['service-follow-up-owner'] : undefined;
  const dueError = attempted ? errors['service-follow-up-due-date'] : undefined;
  function submit(): void {
    setError(null);
    setAttempted(true);
    if (focusFirstInvalidField(errors)) return;
    void run();
  }
  return {
    title,
    setTitle,
    note,
    setNote,
    ownerUserId,
    setOwnerUserId,
    dueAt,
    setDueAt,
    error,
    isPending,
    titleError,
    ownerError,
    dueError,
    submit,
  };
}

function FollowUpFields({
  form,
  workspace,
}: {
  form: ReturnType<typeof useServiceCaseFollowUpForm>;
  workspace: ServiceCaseDetailWorkspace;
}) {
  const { title, setTitle, note, setNote, ownerUserId, setOwnerUserId, dueAt, setDueAt } = form;
  const { titleError, ownerError, dueError } = form;
  return (
    <>
      <Field density="form" label="Titel" htmlFor="service-follow-up-title" required error={titleError}>
        <Input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} />
      </Field>
      <FormPair>
        <Field density="form" label="Zuständig" htmlFor="service-follow-up-owner" required error={ownerError}>
          <SearchableSelect
            value={ownerUserId}
            onChange={setOwnerUserId}
            options={workspace.followUpOwners.map((owner) => ({
              value: owner.userId,
              label: owner.name,
            }))}
            placeholder="Person wählen"
            searchPlaceholder="Person suchen…"
            emptyMessage="Keine Person gefunden"
          />
        </Field>
        <Field
          density="form"
          label="Fällig am"
          htmlFor="service-follow-up-due-date"
          required
          error={dueError}
        >
          <DateTimeField
            idPrefix="service-follow-up-due"
            value={dueAt}
            onChange={setDueAt}
            dateAriaLabel="Fälligkeitsdatum"
            invalid={Boolean(dueError)}
          />
        </Field>
      </FormPair>
      <Field density="form" label="Notiz" htmlFor="service-follow-up-note">
        <Textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} />
      </Field>
    </>
  );
}

export function FollowUpDialog({
  attempt,
  workspace,
  open,
  onOpenChange,
}: FollowUpDialogProps): ReactElement {
  const form = useServiceCaseFollowUpForm({ attempt, workspace, onOpenChange });
  const { error, isPending, submit } = form;
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Nachfassaktion anlegen"
      size="form"
      description="Lege einen klaren nächsten Schritt für diesen Servicefall fest. Die Aktion erscheint in der bestehenden Aufgabenübersicht."
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: serviceCaseForm({
          fields: (
            <>
              <p className="text-sm text-muted-foreground">Quelle: {workspace.serviceCase.caseNumber}</p>
              <FollowUpFields form={form} workspace={workspace} />
            </>
          ),
          retryField: 'service-follow-up-title',
          onSubmit: submit,
          submit: { label: 'Speichern', pending: isPending },
          error,
        }),
      }}
    />
  );
}

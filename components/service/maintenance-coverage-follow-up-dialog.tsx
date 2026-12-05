'use client';

import { useState, type ReactElement } from 'react';

import { RegionLoadError } from '@/components/shared/region-load-error';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { DateTimeField } from '@/components/ui/date-time-field';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import { useServerAction } from '@/hooks/use-server-action';
import { createCustomerFollowUp } from '@/lib/customer-relationships/actions';
import { parseBerlinDateTimeInput, tomorrowMorningInBerlin } from '@werkflow/domain/berlin';
import type { MaintenanceCatalogs, MaintenanceCoverageItem } from '@/lib/maintenance/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

type CoverageFollowUpDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  coverage: MaintenanceCoverageItem;
  currentActorId: string;
  /** Null: the catalog read failed, and the owner field shows the failure. */
  owners: FollowUpOwners | null;
};

/** The follow-up's fields, their errors after a first submit, and the create. */
function useCoverageFollowUpForm({
  onOpenChange,
  coverage,
  currentActorId,
  owners,
}: Omit<CoverageFollowUpDialogProps, 'open'>) {
  const [title, setTitle] = useState(`Wartungsvertrag ${coverage.coverageNumber} prüfen`);
  const [note, setNote] = useState(coverage.operationalNote ?? '');
  const [ownerUserId, setOwnerUserId] = useState(
    owners?.find((owner) => owner.userId === currentActorId)?.userId ?? owners?.[0]?.userId ?? '',
  );
  const [dueAt, setDueAt] = useState(() => tomorrowMorningInBerlin());
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(async () => {
    const dueDate = parseBerlinDateTimeInput(dueAt);
    if (!dueDate) return;
    const result = await createCustomerFollowUp(coverage.clientId, {
      title,
      note,
      ownerUserId,
      dueAt: dueDate.toISOString(),
      sourceType: 'maintenance_coverage',
      sourceId: coverage.id,
    });
    if (!result.success) {
      setError('Die Nachfassaktion konnte nicht angelegt werden.');
      return;
    }
    onOpenChange(false);
    // The follow-up lives under Aufgaben, not on this page: the banner is the
    // only confirmation the user gets here.
    showBanner({ variant: 'success', message: 'Nachfassaktion wurde angelegt.' });
  });
  const errors = {
    'coverage-follow-up-title': title.trim() ? undefined : 'Bitte gib einen Titel ein.',
    'coverage-follow-up-owner': ownerUserId ? undefined : 'Bitte wähle eine zuständige Person.',
    'coverage-follow-up-due-date': parseBerlinDateTimeInput(dueAt)
      ? undefined
      : 'Bitte gib eine Fälligkeit an.',
  };
  const titleError = attempted ? errors['coverage-follow-up-title'] : undefined;
  const ownerError = attempted ? errors['coverage-follow-up-owner'] : undefined;
  const dueError = attempted ? errors['coverage-follow-up-due-date'] : undefined;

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

export function MaintenanceCoverageFollowUpDialog({
  open,
  onOpenChange,
  coverage,
  currentActorId,
  owners,
}: CoverageFollowUpDialogProps): ReactElement {
  const form = useCoverageFollowUpForm({ onOpenChange, coverage, currentActorId, owners });
  const { title, setTitle, note, setNote, ownerUserId, setOwnerUserId, dueAt, setDueAt } = form;
  const { error, isPending, titleError, ownerError, dueError, submit } = form;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={isPending}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nachfassaktion anlegen</DialogTitle>
          <DialogDescription>
            Die Wiedervorlage bleibt eine bestehende Kunden-Nachfassaktion und verweist exakt auf diesen
            Wartungsvertrag.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <p className="rounded-md bg-muted px-3 py-2 text-sm">Quelle: {coverage.coverageNumber}</p>
          <Field label="Titel" htmlFor="coverage-follow-up-title" required error={titleError}>
            <Input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} />
          </Field>
          <FollowUpOwnerField
            owners={owners}
            value={ownerUserId}
            onChange={setOwnerUserId}
            error={ownerError}
          />
          <Field label="Fällig am" htmlFor="coverage-follow-up-due-date" required error={dueError}>
            <DateTimeField
              idPrefix="coverage-follow-up-due"
              value={dueAt}
              onChange={setDueAt}
              dateAriaLabel="Fälligkeitsdatum"
              invalid={Boolean(dueError)}
            />
          </Field>
          <Field label="Notiz" htmlFor="coverage-follow-up-note">
            <Textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} />
          </Field>
          <ErrorText>{error}</ErrorText>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              Abbrechen
            </Button>
            <Button pending={isPending} type="submit" disabled={isPending}>
              Speichern
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type FollowUpOwners = MaintenanceCatalogs['followUpOwners'];

/** The follow-up's owner; a failed catalog read shows in its place with its retry. */
function FollowUpOwnerField({
  owners,
  value,
  onChange,
  error,
}: {
  owners: FollowUpOwners | null;
  value: string;
  onChange: (ownerUserId: string) => void;
  error: string | undefined;
}): ReactElement {
  return (
    <Field label="Zuständig" htmlFor="coverage-follow-up-owner" required error={error}>
      {owners ? (
        <SearchableSelect
          value={value}
          onChange={onChange}
          options={owners.map((owner) => ({ value: owner.userId, label: owner.name }))}
          placeholder="Person wählen"
          searchPlaceholder="Person suchen…"
          emptyMessage="Keine Person gefunden"
        />
      ) : (
        <RegionLoadError>Die zuständigen Personen konnten nicht geladen werden.</RegionLoadError>
      )}
    </Field>
  );
}

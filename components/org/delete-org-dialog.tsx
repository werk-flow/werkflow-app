'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Trash2, AlertTriangle } from 'lucide-react';

import { BUTTON_WIDTH, Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { TextLink } from '@/components/ui/text-link';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure, SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { loadDocument } from '@/lib/navigation/document-load';
import { deleteOrganization, type DeleteOrgResult } from '@/lib/org/delete-action';
import type { OrganizationDeletionScope } from '@/lib/org/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { cn } from '@/lib/utils';

const CONFIRM_NAME_ID = 'confirm-name';
const NAME_MISMATCH = 'Der eingegebene Name stimmt nicht überein.';

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  org_not_found: 'Organisation nicht gefunden.',
  not_authorized: 'Nur der Admin kann die Organisation löschen.',
  name_mismatch: NAME_MISMATCH,
  has_time_records:
    'Die Organisation enthält inzwischen erfasste Arbeitszeiten oder abgeschlossene Perioden und kann deshalb nicht gelöscht werden.',
  has_retained_documents:
    'Die Organisation enthält inzwischen Dokumente mit laufender Aufbewahrungsfrist und kann deshalb nicht gelöscht werden.',
  delete_org_failed:
    'Die Organisation konnte nicht gelöscht werden. Es wurde nichts gelöscht. Versuche es erneut.',
  subscription_end_failed:
    'Wir konnten nicht bestätigen, dass das WerkFlow-Abo der Organisation beendet ist. Es wurde nichts gelöscht. Versuche es erneut.',
};

interface DeleteOrgDialogProps {
  orgName: string;
  /** Null for a caller who may not delete: the trigger stays disabled. */
  scope: OrganizationDeletionScope | null;
}

function ScopeList({ rows }: { rows: readonly (readonly [string, number])[] }) {
  return (
    <dl className="mt-2 divide-y rounded-md border">
      {rows.map(([label, count]) => (
        <div key={label} className="flex items-baseline justify-between gap-4 px-3 py-1.5">
          <dt>{label}</dt>
          <dd className="font-medium text-foreground tabular-nums">{count}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Why the organization stays, each reason with what it holds and what to do. */
function RetainedDescription({ scope }: { scope: OrganizationDeletionScope }) {
  const timeRecords = scope.retentionRefusals.includes('has_time_records');
  const retainedDocuments = scope.retentionRefusals.includes('has_retained_documents');
  const rows: (readonly [string, number])[] = [];
  if (timeRecords) {
    rows.push(
      ['Personen mit erfasster Arbeitszeit', scope.timeTrackedPeople],
      ['Abgeschlossene Perioden', scope.closedPeriods],
      ['Lohnexporte', scope.payrollExports],
    );
  }
  if (retainedDocuments) rows.push(['Dokumente mit laufender Aufbewahrungsfrist', scope.retainedDocuments]);
  return (
    <AlertDialogDescription asChild>
      <div className="space-y-3 text-left text-muted-foreground text-sm">
        <p>
          <span className="font-semibold text-foreground">
            Diese Organisation kann nicht gelöscht werden,
          </span>{' '}
          weil sie Unterlagen enthält, die du gesetzlich aufbewahren musst:
        </p>
        <ScopeList rows={rows} />
        {timeRecords ? (
          <p>
            Arbeitszeitaufzeichnungen und Lohnunterlagen musst du zum Beispiel nach dem Arbeitszeitgesetz und
            dem Mindestlohngesetz aufbewahren. Unter Perioden schließt du offene Monate ab und lädst für jede
            abgeschlossene Periode den Lohnexport herunter.
          </p>
        ) : null}
        {retainedDocuments ? (
          <p>
            Rechnungen, Angebote, Verträge und andere Dokumente mit Aufbewahrungsfrist lassen sich erst nach
            dem Ende ihrer Frist löschen. Unter Dokumente steht bei jeder Datei, bis wann du sie aufbewahren
            musst.
          </p>
        ) : null}
        <p>Mit der Organisation wären diese Unterlagen unwiderruflich weg.</p>
      </div>
    </AlertDialogDescription>
  );
}

/** The irreversible consequence and everything the deletion removes, with counts. */
function DeletionScopeDescription({ scope }: { scope: OrganizationDeletionScope }) {
  return (
    <AlertDialogDescription asChild>
      <div className="text-left text-muted-foreground text-sm">
        <span className="font-semibold text-foreground">
          Diese Aktion kann nicht rückgängig gemacht werden.
        </span>{' '}
        Die Organisation wird dauerhaft gelöscht, zusammen mit allen Daten und gespeicherten Dateien:
        <ScopeList
          rows={[
            ['Mitgliedschaften', scope.members],
            ['Offene Einladungen', scope.openInvites],
            ['Kunden', scope.clients],
            ['Projekte', scope.projects],
            ['Aufträge', scope.jobs],
            ['Personalakten', scope.employeeRecords],
            ['Dokumente, Fotos und Personalunterlagen', scope.documents],
          ]}
        />
        <p className="mt-3">
          Mitglieder, die nur dieser Organisation angehören, werden zur Onboarding-Seite weitergeleitet.
        </p>
        <p className="mt-3">
          Hat die Organisation ein WerkFlow-Abo, endet es sofort. Bezahlte Zeit wird nicht anteilig erstattet.
        </p>
      </div>
    </AlertDialogDescription>
  );
}

/** Below the reason of a failed deletion: the organization stays, but Stripe already ended its subscription. */
function SubscriptionEndedNotice({ onLeave }: { onLeave: () => void }) {
  return (
    <span className="block not-first:mt-2">
      Das WerkFlow-Abo der Organisation ist bereits beendet. Wenn du die Organisation weiter nutzen möchtest,
      schließ das Abo neu ab.{' '}
      <TextLink href="/einstellungen/abonnement-abrechnung" onNavigate={onLeave}>
        Abonnement & Abrechnung
      </TextLink>
    </span>
  );
}

/**
 * The typed name and the delete of a deletion the server allows, below the
 * scope description it receives as children. The content unmounts on close,
 * so a reopened dialog starts empty.
 */
function DeletionConfirmation({
  orgName,
  onDelete,
  onDeleted,
  isLoading,
  notice,
  children,
}: {
  orgName: string;
  onDelete: (confirmationName: string) => Promise<DeleteOrgResult>;
  onDeleted: () => void;
  isLoading: boolean;
  /** What stays true beside the reason of the last failure; null without it. */
  notice: ReactNode;
  children: ReactNode;
}) {
  const [confirmationName, setConfirmationName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { refresh } = useRouterRefresh();

  const handleDelete = async () => {
    setError(null);
    if (confirmationName.trim() !== orgName) {
      setNameError(NAME_MISMATCH);
      focusFirstInvalidField({ [CONFIRM_NAME_ID]: NAME_MISMATCH });
      return;
    }
    setNameError(null);

    try {
      const result = await onDelete(confirmationName);
      if (result.success) {
        onDeleted();
        // A full load so the next page reads the changed active-organization
        // cookie; without a remaining organization the user starts onboarding.
        loadDocument(result.nextOrgId ? '/dashboard?org_deleted=true' : '/onboarding/start?org_deleted=true');
        return;
      }
      setError(describeFailure(result.error, ERROR_MESSAGES, SHARED_FAILURE_MESSAGES.unexpected_error));
      // Time recorded or a document filed since the page loaded: the re-read
      // scope turns the dialog into the refusal with its retention reasons.
      if (result.error === 'has_time_records' || result.error === 'has_retained_documents') refresh();
    } catch {
      setError(SHARED_FAILURE_MESSAGES.unexpected_error);
    }
  };

  return (
    <>
      <AlertDialogBody className="space-y-4">
        {children}
        <Field
          label="Gib den Namen der Organisation ein, um zu bestätigen:"
          htmlFor={CONFIRM_NAME_ID}
          required
          error={nameError}
        >
          <div className="rounded-md bg-panel px-3 py-2 text-sm font-medium wrap-anywhere">{orgName}</div>
          <Input
            id={CONFIRM_NAME_ID}
            value={confirmationName}
            onChange={(e) => {
              setConfirmationName(e.target.value);
              setNameError(null);
              setError(null);
            }}
            placeholder="Organisationsname eingeben"
            disabled={isLoading}
          />
        </Field>
      </AlertDialogBody>
      <DeletionActions
        error={error}
        notice={notice}
        isLoading={isLoading}
        onConfirm={() => void handleDelete()}
      />
    </>
  );
}

function DeletionActions({
  error,
  notice,
  isLoading,
  onConfirm,
}: {
  error: string | null;
  notice: ReactNode;
  isLoading: boolean;
  onConfirm: () => void;
}) {
  const failure = (
    <>
      {error && <span className="block">{error}</span>}
      {notice}
    </>
  );
  return (
    // A failure shows beside the actions, not at the end of the scrolling body.
    <AlertDialogFooter error={notice ? failure : error}>
      <AlertDialogCancel disabled={isLoading}>Abbrechen</AlertDialogCancel>
      <AlertDialogAction
        // Keep the dialog open until the server confirms; a failure must
        // stay visible at the point of action.
        onClick={(event) => {
          event.preventDefault();
          onConfirm();
        }}
        pending={isLoading}
        variant="destructive"
      >
        {isLoading ? 'Wird gelöscht…' : 'Endgültig löschen'}
      </AlertDialogAction>
    </AlertDialogFooter>
  );
}

/**
 * An organization with records under a retention duty names each reason
 * instead of the deletion, and offers its periods for recorded time;
 * otherwise the dialog lists what goes and asks for the name.
 */
export function DeleteOrgDialog({ orgName, scope }: DeleteOrgDialogProps) {
  const [open, setOpen] = useState(false);
  // Kept here, not in the confirmation: it outlives a further attempt and the change into the refusal.
  const [subscriptionEnded, setSubscriptionEnded] = useState(false);
  const { run: runDelete, isPending: isLoading } = useServerAction(deleteOrganization);
  const refusals = scope?.retentionRefusals ?? [];
  const retained = refusals.length > 0;
  // Hidden while a further attempt runs: its link would leave the page before the answer.
  const notice =
    subscriptionEnded && !isLoading ? <SubscriptionEndedNotice onLeave={() => setOpen(false)} /> : null;

  const handleOpenChange = (next: boolean) => {
    // A new subscription may run since the dialog was last open.
    if (next) setSubscriptionEnded(false);
    setOpen(next);
  };

  const handleDelete = async (confirmationName: string) => {
    const result = await runDelete(confirmationName);
    if (!result.success && 'subscriptionEnded' in result) setSubscriptionEnded(true);
    return result;
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange} pending={isLoading}>
      <AlertDialogTrigger asChild>
        <Button variant="outline" className={BUTTON_WIDTH['form-submit']} disabled={!scope}>
          <Trash2 className="size-4" />
          Organisation löschen
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent
        className="sm:max-w-md"
        // The refusal codes, which the staging kit reads to retire a run the app keeps (scripts/staging/kit.ts).
        data-retention-refusals={retained ? refusals.join(' ') : undefined}
      >
        <AlertDialogHeader>
          <AlertDialogTitle className={cn('flex items-center gap-2', !retained && 'text-destructive')}>
            <AlertTriangle className="size-5" />
            Organisation löschen
          </AlertDialogTitle>
        </AlertDialogHeader>
        {retained ? (
          <>
            <AlertDialogBody>{scope ? <RetainedDescription scope={scope} /> : null}</AlertDialogBody>
            <AlertDialogFooter error={notice}>
              <AlertDialogCancel>
                {refusals.includes('has_time_records') ? 'Abbrechen' : 'Schließen'}
              </AlertDialogCancel>
              {refusals.includes('has_time_records') ? (
                <AlertDialogAction asChild>
                  <Link href="/zeiterfassung/perioden">Zu den Perioden</Link>
                </AlertDialogAction>
              ) : null}
            </AlertDialogFooter>
          </>
        ) : (
          <DeletionConfirmation
            orgName={orgName}
            onDelete={handleDelete}
            onDeleted={() => setOpen(false)}
            isLoading={isLoading}
            notice={notice}
          >
            {scope ? <DeletionScopeDescription scope={scope} /> : null}
          </DeletionConfirmation>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}

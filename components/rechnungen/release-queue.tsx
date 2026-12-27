'use client';

import { Stamp } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { ClientRecipientLine } from '@/components/shared/client-recipient-line';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { AlertDialogBody } from '@/components/ui/alert-dialog';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { SectionError } from '@/components/ui/section-error';
import { TextLink } from '@/components/ui/text-link';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { formatEuroCents, formatTaxRate } from '@/lib/document-rendering/format';
import { releaseUnremarkableInvoices } from '@/lib/invoices/batch-release-actions';
import {
  batchOf,
  type BatchReleaseFailure,
  type BatchReleaseInput,
  type ReleaseQueueEntry,
} from '@/lib/invoices/batch-release';
import { INVOICE_KIND_LABELS, MAX_DEDUCTED_INSTALMENTS } from '@/lib/invoices/types';
import type { UnusualReason } from '@/lib/invoices/unusual';
import { formatBerlinDateTime } from '@/lib/utils';
import { INVOICE_FAILURE_MESSAGES } from './invoice-failure-messages';

/** Why an invoice stands out, as the list says it. */
const UNUSUAL_REASON_LABELS: Record<UnusualReason, string> = {
  negative_total: 'Der Gesamtbetrag ist negativ.',
  credit_line: 'Sie enthält eine Gutschrift (negative Menge).',
  undeducted_instalments:
    'Die Schlussrechnung zieht Anzahlungen oder Abschläge des Vorhabens nicht ab, die an einen anderen Kunden oder Rechnungsempfänger gingen.',
  too_many_instalments: `Die Schlussrechnung hat mehr als ${MAX_DEDUCTED_INSTALMENTS} Anzahlungen und Abschläge. Öffne sie, um die Abzüge zu prüfen.`,
  correction: 'Sie korrigiert eine stornierte Rechnung.',
  other_recipient: 'Der Rechnungsempfänger ist nicht der Kunde.',
};

const RELEASE_FAILED = INVOICE_FAILURE_MESSAGES.batch_release_failed ?? '';
const ITEM_FAILURE_MESSAGES = {
  ...INVOICE_FAILURE_MESSAGES,
  release_set_changed: 'Die Liste hat sich geändert. Prüfe sie, bevor du erneut freigibst.',
};

/** A draft the last press did not issue, with why; it waits on in the list. */
type ShownFailure = { id: string; clientName: string; reason: string };

/** What the last press left to do: drafts it did not issue, and issued ones whose original is not filed. */
type PressNotices = { failed: ShownFailure[]; unfiled: Array<{ id: string; clientName: string }> };

const NO_NOTICES: PressNotices = { failed: [], unfiled: [] };

const NO_UNREMARKABLE = (
  <EmptyState
    size="compact"
    title="Keine unauffällige Rechnung wartet."
    reason="Jede wartende Rechnung hat einen Hinweis."
    nextStep="Prüfe sie unten einzeln."
  />
);

const NO_UNUSUAL = (
  <EmptyState
    size="compact"
    title="Keine auffällige Rechnung wartet."
    reason="Keine wartende Rechnung hat einen Hinweis."
    done
  />
);

/**
 * The Admin's release list: the unremarkable drafts, released together with
 * one press, and the unusual ones, each with why it stands out, to open and
 * release or return one by one. Another session's submit, release or return
 * reads the list again.
 */
export function ReleaseQueue({ entries }: { entries: readonly ReleaseQueueEntry[] }) {
  useRealtimeRouterRefresh({
    tables: [
      'clients',
      'documents',
      'employee_records',
      'inventory_items',
      'invoices',
      'jobs',
      'organization_members',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
      'profile_signals',
      'projects',
      'service_cases',
    ],
  });
  const [notices, setNotices] = useState<PressNotices>(NO_NOTICES);
  const unremarkable = entries.filter((entry) => entry.reasons.length === 0);
  const unusual = entries.filter((entry) => entry.reasons.length > 0);
  if (entries.length === 0 && notices === NO_NOTICES) {
    return (
      <EmptyState
        title="Keine Rechnung wartet auf Freigabe"
        reason="Alles Vorgelegte ist freigegeben; legt das Büro eine neue Rechnung vor, steht sie hier."
        done
      />
    );
  }
  return (
    <div className="space-y-8">
      <PressNoticeList notices={notices} />
      <section className="space-y-3" aria-labelledby="freigabe-unauffaellig">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h3 id="freigabe-unauffaellig" className="text-base font-semibold">
              Unauffällig ({unremarkable.length})
            </h3>
            <p className="text-sm text-muted-foreground">
              Nichts Ungewöhnliches: Du gibst sie gemeinsam frei.
            </p>
          </div>
          {unremarkable.length > 0 && (
            <BatchReleaseButton
              batch={batchOf(entries)}
              waiting={unremarkable.length}
              onNotices={setNotices}
            />
          )}
        </div>
        {unremarkable.length === 0 ? NO_UNREMARKABLE : <QueueRows entries={unremarkable} />}
      </section>
      <section className="space-y-3" aria-labelledby="freigabe-auffaellig">
        <div className="space-y-1">
          <h3 id="freigabe-auffaellig" className="text-base font-semibold">
            Auffällig ({unusual.length})
          </h3>
          <p className="text-sm text-muted-foreground">
            Öffne jede einzeln und gib sie frei oder mit einem Hinweis zurück.
          </p>
        </div>
        {unusual.length === 0 ? NO_UNUSUAL : <QueueRows entries={unusual} />}
      </section>
    </div>
  );
}

/** Each draft as a link to its page: customer, kind, amount, who submitted it, and any reasons. */
function QueueRows({ entries }: { entries: readonly ReleaseQueueEntry[] }) {
  return (
    <div className="space-y-2">
      {entries.map((entry) => (
        <ListRow key={entry.id} rowId={entry.id} asChild interactive>
          <Link
            href={`/rechnungen/${entry.id}`}
            aria-label={`Rechnung öffnen: ${entry.clientName}, ${INVOICE_KIND_LABELS[entry.kind]}`}
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 text-sm font-medium">
                  <ClientRecipientLine clientName={entry.clientName} recipientName={entry.recipientName} />
                </div>
                {entry.grossCents !== null && (
                  <span className="shrink-0 text-sm font-medium tabular-nums">
                    {formatEuroCents(entry.grossCents)}
                  </span>
                )}
              </div>
              <p className="text-xs break-words text-muted-foreground">
                {INVOICE_KIND_LABELS[entry.kind]} · vorgelegt
                {entry.submittedByName ? ` von ${entry.submittedByName}` : ''} am{' '}
                {formatBerlinDateTime(entry.submittedAt)}
              </p>
              {entry.skonto && (
                <p className="text-xs text-muted-foreground">
                  Skonto für Anzahlung: {formatSkonto(entry.skonto)}
                </p>
              )}
              {entry.reasons.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-5 text-sm text-warning-text">
                  {entry.reasons.map((reason) => (
                    <li key={reason}>{UNUSUAL_REASON_LABELS[reason]}</li>
                  ))}
                </ul>
              )}
            </div>
          </Link>
        </ListRow>
      ))}
    </div>
  );
}

function formatSkonto(skonto: NonNullable<ReleaseQueueEntry['skonto']>): string {
  return `${formatTaxRate(skonto.basisPoints)} · ${formatEuroCents(skonto.netCents)} netto`;
}

function BatchSkontoConfirmation({ entries }: { entries: readonly ReleaseQueueEntry[] }) {
  const discounts = entries.flatMap(({ id, clientName, skonto }) =>
    skonto === null ? [] : [{ id, clientName, skonto }],
  );
  // Hidden while empty: none of the chosen invoices takes off a Skonto.
  if (discounts.length === 0) return null;
  return (
    <AlertDialogBody>
      <p>Mit der Freigabe bestätigst du auch das Skonto für Anzahlung.</p>
      <ul className="list-disc space-y-1 pl-5">
        {discounts.map(({ id, clientName, skonto }) => (
          <li key={id}>
            {clientName}: {formatSkonto(skonto)}
          </li>
        ))}
      </ul>
    </AlertDialogBody>
  );
}

function batchReleaseInputFor(entries: readonly ReleaseQueueEntry[]): BatchReleaseInput {
  return {
    invoices: entries.map((entry) => ({
      invoiceId: entry.id,
      expectedVersion: entry.version,
      attemptKey: crypto.randomUUID(),
      deductedInvoiceIds: entry.deductedInvoiceIds,
      expectedSkontoBasisPoints: entry.skonto?.basisPoints ?? null,
    })),
  };
}

/**
 * „Alle unauffälligen freigeben (n)“. The confirmation fixes the batch it
 * shows and one attempt key per draft when it opens, so a press repeated
 * after a lost answer issues nothing twice.
 */
function BatchReleaseButton({
  batch: currentBatch,
  waiting,
  onNotices,
}: {
  batch: readonly ReleaseQueueEntry[];
  /** All unremarkable drafts; a press takes at most `batch`, the oldest. */
  waiting: number;
  onNotices: (notices: PressNotices) => void;
}) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const { run } = useServerAction(releaseUnremarkableInvoices);
  const [pressed, setPressed] = useState<{
    entries: readonly ReleaseQueueEntry[];
    waiting: number;
    input: BatchReleaseInput;
  } | null>(null);
  const batch = pressed?.entries ?? currentBatch;
  const remaining = (pressed?.waiting ?? waiting) - batch.length;
  const label =
    currentBatch.length < waiting
      ? `Die ältesten ${currentBatch.length} freigeben`
      : `Alle unauffälligen freigeben (${currentBatch.length})`;
  return (
    <ConfirmActionDialog
      onOpenChange={(open) => {
        setPressed(
          open ? { entries: currentBatch, waiting, input: batchReleaseInputFor(currentBatch) } : null,
        );
      }}
      trigger={
        <Button type="button">
          <Stamp className="size-4" />
          {label}
        </Button>
      }
      title={batch.length === 1 ? 'Eine Rechnung freigeben?' : `${batch.length} Rechnungen freigeben?`}
      description={
        <>
          <p>
            Jede Rechnung erhält ihre eigene Rechnungsnummer und das heutige Rechnungsdatum, in der
            Reihenfolge, in der sie vorgelegt wurden. Danach lässt sich keine mehr ändern oder löschen.
          </p>
          {remaining > 0 && (
            <p className="mt-2">Die übrigen {remaining} gibst du danach mit einem weiteren Klick frei.</p>
          )}
        </>
      }
      confirmLabel="Freigeben"
      onConfirm={async () => {
        if (!pressed) return RELEASE_FAILED;
        const result = await run(pressed.input).catch(() => null);
        if (!result) return INVOICE_FAILURE_MESSAGES.batch_release_lost ?? RELEASE_FAILED;
        if (!result.success) {
          router.refresh();
          return describeFailure(result.error, INVOICE_FAILURE_MESSAGES, RELEASE_FAILED);
        }
        const names = new Map(pressed.entries.map((entry) => [entry.id, entry.clientName]));
        const nameOf = (id: string) => names.get(id) ?? 'Rechnung';
        onNotices({
          failed: shownFailuresOf(result.failed, nameOf),
          unfiled: result.released.flatMap((entry) =>
            entry.originalFiled ? [] : [{ id: entry.invoiceId, clientName: nameOf(entry.invoiceId) }],
          ),
        });
        showBanner(releasedBanner(result.released.length));
        router.refresh();
        return null;
      }}
    >
      <BatchSkontoConfirmation entries={batch} />
    </ConfirmActionDialog>
  );
}

/** Each draft the press did not issue, named by its customer, with the refusal or the rules' findings. */
function shownFailuresOf(
  failed: readonly BatchReleaseFailure[],
  nameOf: (id: string) => string,
): ShownFailure[] {
  return failed.map((failure) => ({
    id: failure.invoiceId,
    clientName: nameOf(failure.invoiceId),
    reason:
      failure.findings.length > 0
        ? `Die Prüfung fand fehlende Angaben (${failure.findings.map((finding) => finding.label).join(', ')}).`
        : describeFailure(failure, ITEM_FAILURE_MESSAGES, RELEASE_FAILED),
  }));
}

/** How many drafts the press issued. */
function releasedBanner(released: number): { variant: 'success' | 'info'; message: string } {
  if (released === 0) return { variant: 'info', message: 'Für keine Rechnung ist die Freigabe bestätigt.' };
  return {
    variant: 'success',
    message:
      released === 1
        ? 'Eine Rechnung ist freigegeben und ausgestellt.'
        : `${released} Rechnungen sind freigegeben und ausgestellt.`,
  };
}

/** The drafts the last press did not issue, with why, and the issued ones still without their original. */
function PressNoticeList({ notices }: { notices: PressNotices }) {
  return (
    <>
      {notices.failed.length > 0 && (
        <SectionError title="Für diese Rechnungen ist keine Freigabe bestätigt:">
          <ul className="list-disc space-y-1 pl-5">
            {notices.failed.map((failure) => (
              <li key={failure.id}>
                <TextLink href={`/rechnungen/${failure.id}`}>{failure.clientName}</TextLink>: {failure.reason}
              </li>
            ))}
          </ul>
        </SectionError>
      )}
      {notices.unfiled.length > 0 && (
        <div className="space-y-2 rounded-lg border border-warning-line bg-warning-soft p-4 text-sm text-warning-soft-foreground">
          <p>
            <span className="font-medium">Beleg ausstehend.</span> Diese Rechnungen sind ausgestellt, ihr
            Original ist aber noch nicht abgelegt. Öffne sie und wähle „Beleg erstellen“; Nummer und Inhalt
            bleiben gleich.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            {notices.unfiled.map((entry) => (
              <li key={entry.id}>
                <TextLink href={`/rechnungen/${entry.id}`}>{entry.clientName}</TextLink>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

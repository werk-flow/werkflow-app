'use client';

import { useRouter } from 'next/navigation';
import { useState, type ReactElement } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import type { ListGroup } from '@/components/shared/list-page-frame';
import type { RegionState } from '@/components/shared/section';
import { useBanner } from '@/components/ui/banner';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { releaseUnremarkableInvoices } from '@/lib/invoices/batch-release-actions';
import {
  batchOf,
  type BatchReleaseFailure,
  type BatchReleaseInput,
  type ReleaseQueueEntry,
} from '@/lib/invoices/batch-release';
import { INVOICE_FAILURE_MESSAGES } from './invoice-failure-messages';
import { RELEASE_PAGE, UNREMARKABLE_GROUP, UNUSUAL_GROUP, releaseLabel } from './release-queue-frame';
import {
  BatchReleaseDescription,
  BatchSkontoConfirmation,
  PressNoticeList,
  ReleaseRows,
  type PressNotices,
} from './release-queue-rows';

const RELEASE_FAILED = INVOICE_FAILURE_MESSAGES.batch_release_failed ?? '';
const ITEM_FAILURE_MESSAGES = {
  ...INVOICE_FAILURE_MESSAGES,
  release_set_changed: 'Die Liste hat sich geändert. Prüfe sie, bevor du erneut freigibst.',
};

/** A notice can name an invoice that was not released, so the list below it does not say that all are. */
const nothingWaits = (notices: PressNotices | null): RegionState => ({
  kind: 'empty',
  empty: {
    title: 'Keine Rechnung wartet auf Freigabe',
    reason: notices
      ? 'Legt das Büro eine neue Rechnung vor, steht sie hier.'
      : 'Alles Vorgelegte ist freigegeben; legt das Büro eine neue Rechnung vor, steht sie hier.',
    done: true,
  },
});

const NO_UNREMARKABLE: RegionState = {
  kind: 'empty',
  empty: {
    size: 'compact',
    title: 'Keine unauffällige Rechnung wartet.',
    reason: 'Jede wartende Rechnung hat einen Hinweis.',
    nextStep: 'Prüfe sie unten einzeln.',
  },
};

const NO_UNUSUAL: RegionState = {
  kind: 'empty',
  empty: {
    size: 'compact',
    title: 'Keine auffällige Rechnung wartet.',
    reason: 'Keine wartende Rechnung hat einen Hinweis.',
    done: true,
  },
};

function groupsOf(entries: readonly ReleaseQueueEntry[]): ListGroup[] {
  const group = (
    words: Pick<ListGroup, 'title' | 'note'>,
    rows: readonly ReleaseQueueEntry[],
    none: RegionState,
  ): ListGroup => ({
    ...words,
    count: rows.length,
    state: rows.length === 0 ? none : { kind: 'ready', content: <ReleaseRows entries={rows} /> },
  });
  return [
    group(
      UNREMARKABLE_GROUP,
      entries.filter((entry) => entry.reasons.length === 0),
      NO_UNREMARKABLE,
    ),
    group(
      UNUSUAL_GROUP,
      entries.filter((entry) => entry.reasons.length > 0),
      NO_UNUSUAL,
    ),
  ];
}

/** What a press releases, fixed when its confirmation opens. */
type Press = { entries: readonly ReleaseQueueEntry[]; waiting: number; input: BatchReleaseInput };

/**
 * The Admin's release list: the unremarkable drafts, released together with
 * one press, and the unusual ones, each with why it stands out, to open and
 * release or return one by one. Another session's submit, release or return
 * reads the list again. `unavailable` stands in for a list that could not be
 * read; what the last press left to do stays above it.
 */
export function ReleaseQueue({
  entries,
  unavailable,
}:
  | { entries: readonly ReleaseQueueEntry[]; unavailable?: never }
  | { entries?: never; unavailable: ReactElement }) {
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
  const [notices, setNotices] = useState<PressNotices | null>(null);
  const [pressed, setPressed] = useState<Press | null>(null);
  const batch = batchOf(entries ?? []);
  const waiting = (entries ?? []).filter((entry) => entry.reasons.length === 0).length;
  return (
    <>
      <ListPage
        title={RELEASE_PAGE.title}
        back={RELEASE_PAGE.back}
        summary={RELEASE_PAGE.summary}
        icon="stamp"
        primary={
          batch.length === 0
            ? null
            : {
                kind: 'action',
                label: releaseLabel(batch.length, waiting),
                docked: true,
                onClick: () => setPressed({ entries: batch, waiting, input: batchReleaseInputFor(batch) }),
              }
        }
      >
        <ListPageContent
          notice={notices && <PressNoticeList notices={notices} entries={entries ?? []} />}
          results={
            unavailable
              ? { kind: 'ready', content: unavailable }
              : entries.length === 0
                ? nothingWaits(notices)
                : groupsOf(entries)
          }
        />
      </ListPage>
      {(pressed || batch.length > 0) && (
        <BatchReleaseDialog
          pressed={pressed}
          unavailable={unavailable}
          next={{ entries: batch, waiting }}
          onClose={() => setPressed(null)}
          onNotices={setNotices}
        />
      )}
    </>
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
 * The one confirmation behind the header's and the phone's button. It fixes
 * the batch it shows and one attempt key per draft when it opens, so a press
 * repeated after a lost answer issues nothing twice.
 */
function BatchReleaseDialog({
  pressed,
  unavailable,
  next,
  onClose,
  onNotices,
}: {
  pressed: Press | null;
  unavailable: ReactElement | undefined;
  /** What the next press would take, shown while the dialog fades out. */
  next: Pick<Press, 'entries' | 'waiting'>;
  onClose: () => void;
  onNotices: (notices: PressNotices | null) => void;
}) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const { run } = useServerAction(releaseUnremarkableInvoices);
  const { entries, waiting } = pressed ?? next;
  return (
    <ConfirmActionDialog
      open={pressed !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={entries.length === 1 ? 'Eine Rechnung freigeben?' : `${entries.length} Rechnungen freigeben?`}
      description={<BatchReleaseDescription remaining={waiting - entries.length} />}
      confirmLabel="Freigeben"
      confirmDisabled={Boolean(unavailable)}
      onConfirm={async () => {
        if (!pressed || unavailable) return RELEASE_FAILED;
        const result = await run(pressed.input).catch(() => null);
        if (!result) return INVOICE_FAILURE_MESSAGES.batch_release_lost ?? RELEASE_FAILED;
        if (!result.success) {
          router.refresh();
          return describeFailure(result.error, INVOICE_FAILURE_MESSAGES, RELEASE_FAILED);
        }
        const names = new Map(pressed.entries.map((entry) => [entry.id, entry.clientName]));
        const nameOf = (id: string) => names.get(id) ?? 'Rechnung';
        const left: PressNotices = {
          failed: shownFailuresOf(result.failed, nameOf),
          unfiled: result.released.flatMap((entry) =>
            entry.originalFiled ? [] : [{ id: entry.invoiceId, clientName: nameOf(entry.invoiceId) }],
          ),
        };
        onNotices(left.failed.length + left.unfiled.length > 0 ? left : null);
        showBanner(releasedBanner(result.released.length));
        router.refresh();
        return null;
      }}
    >
      <BatchSkontoConfirmation entries={entries} />
      {unavailable}
    </ConfirmActionDialog>
  );
}

/** Each draft the press did not issue, named by its customer, with the refusal or the rules' findings. */
function shownFailuresOf(
  failed: readonly BatchReleaseFailure[],
  nameOf: (id: string) => string,
): PressNotices['failed'] {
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

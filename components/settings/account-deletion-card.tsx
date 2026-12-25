'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';

import {
  ACCOUNT_DELETION_BUTTONS,
  AccountDeletionFacts,
  AccountDeletionFrame,
  AdminAccountDeletionNote,
} from '@/components/settings/account-deletion-parts';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { requestAccountDeletion, withdrawAccountDeletionRequest } from '@/lib/account-deletion/actions';
import type { AccountDeletionState } from '@/lib/account-deletion/own-state';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { formatGermanDate } from '@/lib/utils';
import { describeFailure } from '@werkflow/copy/action-messages';

const REQUEST_FAILED = 'Deine Anfrage konnte nicht gesendet werden. Versuche es erneut.';
const WITHDRAW_FAILED = 'Deine Anfrage konnte nicht zurückgezogen werden. Versuche es erneut.';
const ERROR_MESSAGES = {
  not_a_member: 'Du bist kein Mitglied dieser Organisation mehr. Lade die Seite neu.',
  admin_cannot_request: 'Du bist jetzt Admin dieser Organisation. Lade die Seite neu.',
} satisfies Record<string, string>;

/** „Konto löschen“: a member asks the Admin and can take that back; an Admin reads their own way. */
export function AccountDeletionCard({
  organizationId,
  organizationName,
  state,
}: {
  organizationId: string;
  organizationName: string;
  state: AccountDeletionState | 'load_failed';
}) {
  return (
    <AccountDeletionFrame>
      {state === 'load_failed' ? (
        <RegionLoadError title="Der Stand deiner Kontolöschung konnte nicht geladen werden" />
      ) : state.kind === 'admin' ? (
        <AdminWay organizationName={organizationName} deletable={state.organizationDeletable} />
      ) : (
        <MemberRequest
          organizationId={organizationId}
          organizationName={organizationName}
          serverRequestedAt={state.requestedAt}
        />
      )}
    </AccountDeletionFrame>
  );
}

function AdminWay({ organizationName, deletable }: { organizationName: string; deletable: boolean }) {
  return (
    <>
      <AdminAccountDeletionNote organizationName={organizationName} />
      {deletable ? (
        <>
          <p className="text-sm text-muted-foreground">
            Lösche zuerst die Organisation. Danach kannst du dein Konto löschen, wenn du in keiner
            Organisation mehr Mitglied bist.
          </p>
          <Button asChild variant="outline">
            <Link href="/einstellungen/organisation">{ACCOUNT_DELETION_BUTTONS.organization}</Link>
          </Button>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {organizationName} kann zurzeit nicht gelöscht werden, weil die Organisation Unterlagen enthält, die
          du gesetzlich aufbewahren musst. Wenn du Fragen dazu hast, erreichst du den Support über „Problem
          melden“.
        </p>
      )}
    </>
  );
}

type OwnRequest = { id: string; requested: boolean };
const getOwnRequestId = (request: OwnRequest): string => request.id;

function MemberRequest({
  organizationId,
  organizationName,
  serverRequestedAt,
}: {
  organizationId: string;
  organizationName: string;
  serverRequestedAt: string | null;
}) {
  // One entry, the caller's request here: a click changes it at once and a failure reverts it.
  const items = useMemo(
    () => [{ id: organizationId, requested: serverRequestedAt !== null }],
    [organizationId, serverRequestedAt],
  );
  const requests = useOptimisticList<OwnRequest>({
    items,
    getId: getOwnRequestId,
    placement: { strategy: 'no-inserts' },
  });
  const requested = requests.items.some(({ item }) => item.requested);
  // Stands in for the server's time until the refreshed props carry it.
  const [askedAt, setAskedAt] = useState('');
  const [error, setError] = useState<string | null>(null);
  const settleOnChange = useSettleOnChange(serverRequestedAt);
  const { run, isPending } = usePendingTask();
  const busy = isPending || requests.hasPending;

  async function confirm(write: ReturnType<typeof requestAccountDeletion>, since: number, failed: string) {
    let refusal: string | null;
    try {
      const result = await write;
      refusal = result.success ? null : describeFailure(result.error, ERROR_MESSAGES, failed);
    } catch {
      refusal = failed;
    }
    if (refusal !== null) {
      requests.revert(organizationId, refusal, setError);
      return;
    }
    // The action revalidates, so its response renders the new props, which carry the change.
    void settleOnChange(since).then(() => requests.discard(organizationId));
  }

  async function ask() {
    const since = settleOnChange.markChange();
    setError(null);
    setAskedAt(new Date().toISOString());
    requests.update(organizationId, { id: organizationId, requested: true });
    await confirm(requestAccountDeletion(organizationId), since, REQUEST_FAILED);
  }

  async function withdraw() {
    const since = settleOnChange.markChange();
    setError(null);
    requests.update(organizationId, { id: organizationId, requested: false });
    await confirm(withdrawAccountDeletionRequest(organizationId), since, WITHDRAW_FAILED);
  }

  return (
    <>
      <AccountDeletionFacts organizationName={organizationName} />
      <div className="space-y-3" {...unconfirmedMarker(busy)}>
        {requested ? (
          <div className="space-y-1" role="status">
            <p className="text-sm font-medium text-foreground">
              Löschung angefragt am {formatGermanDate(serverRequestedAt ?? askedAt)}
            </p>
            <p className="text-sm text-muted-foreground">
              Deine Anfrage steht beim Admin in den Aufgaben. Bis zur Entscheidung ändert sich für dich
              nichts.
            </p>
          </div>
        ) : null}
        <Button variant="outline" pending={busy} onClick={() => void run(requested ? withdraw : ask)}>
          {requested ? ACCOUNT_DELETION_BUTTONS.withdraw : ACCOUNT_DELETION_BUTTONS.request}
        </Button>
        <ErrorText>{error}</ErrorText>
      </div>
    </>
  );
}

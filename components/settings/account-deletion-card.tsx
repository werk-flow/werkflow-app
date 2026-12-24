'use client';

import { useState } from 'react';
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
import { useServerAction } from '@/hooks/use-server-action';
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
            Lösche zuerst die Organisation. Danach kannst du dein Konto löschen.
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

function MemberRequest({
  organizationId,
  organizationName,
  serverRequestedAt,
}: {
  organizationId: string;
  organizationName: string;
  serverRequestedAt: string | null;
}) {
  const settleOnChange = useSettleOnChange(serverRequestedAt);
  // What the person asked for, shown until the refreshed props carry it.
  const [asked, setAsked] = useState<{ requestedAt: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending, isSettling } = useServerAction(
    async (withdraw: boolean, since: number) => ({
      result: await (withdraw ? withdrawAccountDeletionRequest : requestAccountDeletion)(organizationId),
      since,
    }),
    {
      // The action revalidates, so its response renders the new props.
      settle: async ({ result, since }) => {
        if (!result.success) return;
        await settleOnChange(since);
        setAsked(null);
      },
    },
  );
  const busy = isPending || isSettling;
  const requestedAt = asked ? asked.requestedAt : serverRequestedAt;

  async function submit() {
    const withdraw = requestedAt !== null;
    const failed = withdraw ? WITHDRAW_FAILED : REQUEST_FAILED;
    setAsked({ requestedAt: withdraw ? null : new Date().toISOString() });
    setError(null);
    try {
      const { result } = await run(withdraw, settleOnChange.markChange());
      if (!result.success) {
        setAsked(null);
        setError(describeFailure(result.error, ERROR_MESSAGES, failed));
      }
    } catch {
      setAsked(null);
      setError(failed);
    }
  }

  return (
    <>
      <AccountDeletionFacts organizationName={organizationName} />
      <div className="space-y-3" {...unconfirmedMarker(busy)}>
        {requestedAt ? (
          <div className="space-y-1" role="status">
            <p className="text-sm font-medium text-foreground">
              Löschung angefragt am {formatGermanDate(requestedAt)}
            </p>
            <p className="text-sm text-muted-foreground">
              Deine Anfrage steht beim Admin in den Aufgaben. Bis zur Entscheidung ändert sich für dich
              nichts.
            </p>
          </div>
        ) : null}
        <Button variant="outline" pending={busy} onClick={() => void submit()}>
          {requestedAt ? ACCOUNT_DELETION_BUTTONS.withdraw : ACCOUNT_DELETION_BUTTONS.request}
        </Button>
        <ErrorText>{error}</ErrorText>
      </div>
    </>
  );
}

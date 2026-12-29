'use client';

import { useMemo, useState } from 'react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useServerAction } from '@/hooks/use-server-action';
import { withdrawPhotoRequest } from '@/lib/photo-cases/actions';
import type { FurtherRequest } from '@/lib/photo-cases/case-page';
import { PHOTO_CASE_REFUSALS, PHOTO_REQUEST_WITHDRAW_FAILED } from '@/lib/photo-cases/messages';
import { formatGermanDate } from '@/lib/utils';
import { describeFailure } from '@werkflow/copy/action-messages';

const lazyWithdrawDialog = lazyDialog(() =>
  import('./case-request-dialogs').then((mod) => mod.WithdrawRequestDialog),
);

/** „Zurücknehmen“ takes its own button away with the request; what the page shows first then gets the focus. */
export const OPEN_REQUEST_FOCUS = 'fall-anforderung';

const requestId = ({ id }: FurtherRequest) => id;

/**
 * The open request, gone at the press that takes it back. A failure brings it back with its message. When a refresh
 * took the request away first, `goneError` still says why it was refused; without a refusal it was taken back.
 */
export function useOpenRequest(organizationId: string, caseId: string, missing: FurtherRequest | null) {
  const read = useMemo(() => (missing ? [missing] : []), [missing]);
  const requests = useOptimisticList({
    items: read,
    getId: requestId,
    placement: { strategy: 'no-inserts' },
  });
  const [failure, setFailure] = useState<{ id: string; message: string; refused: boolean } | null>(null);
  const { run, isPending } = useServerAction((id: string) => {
    requests.remove(id);
    return withdrawPhotoRequest({ organizationId, caseId, requestId: id });
  });
  const shown = requests.items[0]?.item ?? null;
  return {
    missing: shown,
    error: failure && failure.id === shown?.id ? failure.message : null,
    goneError: failure?.refused && failure.id !== shown?.id ? failure.message : null,
    dismissFailure: () => setFailure(null),
    withdrawing: isPending,
    withdraw: async ({ id }: FurtherRequest) => {
      setFailure(null);
      const answer = await run(id).catch(() => ({ success: false, error: 'withdraw_failed' }) as const);
      if (answer.success) requests.settle(id);
      else
        requests.revert(
          id,
          describeFailure(answer.error, PHOTO_CASE_REFUSALS, PHOTO_REQUEST_WITHDRAW_FAILED),
          (message) => setFailure({ id, message, refused: Object.hasOwn(PHOTO_CASE_REFUSALS, answer.error) }),
        );
    },
  };
}

/** What the office waits for: its text, where the customer stands, a further link, and the way back. */
export function OpenRequest({
  missing,
  words,
  remind,
  disabled,
  error,
  preloadLink,
  onFurtherLink,
  onWithdraw,
}: {
  missing: FurtherRequest;
  words: string;
  remind: boolean;
  disabled: boolean;
  error: string | null;
  preloadLink: () => void;
  onFurtherLink: () => void;
  onWithdraw: (request: FurtherRequest) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="grid gap-4 text-sm">
      <div className="grid gap-1">
        <p className="whitespace-pre-wrap wrap-anywhere">{missing.wanted}</p>
        <p className="text-action text-muted-foreground">
          Angefordert am {formatGermanDate(missing.askedAt)}. {words}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onPointerEnter={preloadLink}
          onPointerDown={preloadLink}
          onFocus={preloadLink}
          onClick={onFurtherLink}
        >
          {remind ? 'Erinnern' : 'Neuer Link'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={disabled}
          data-focus-key={OPEN_REQUEST_FOCUS}
          onPointerEnter={lazyWithdrawDialog.preload}
          onPointerDown={lazyWithdrawDialog.preload}
          onFocus={lazyWithdrawDialog.preload}
          onClick={() => setConfirming(true)}
        >
          Anforderung zurücknehmen
        </Button>
        <lazyWithdrawDialog.Dialog
          open={confirming}
          onOpenChange={setConfirming}
          onConfirm={() => onWithdraw(missing)}
        />
      </div>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}

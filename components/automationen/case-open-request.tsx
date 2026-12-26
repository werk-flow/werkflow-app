'use client';

import { useMemo, useState } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useServerAction } from '@/hooks/use-server-action';
import { withdrawPhotoRequest } from '@/lib/photo-cases/actions';
import type { FurtherRequest } from '@/lib/photo-cases/case-page';
import { PHOTO_CASE_REFUSALS, PHOTO_REQUEST_WITHDRAW_FAILED } from '@/lib/photo-cases/messages';
import { formatGermanDate } from '@/lib/utils';
import { describeFailure } from '@werkflow/copy/action-messages';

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

/** What goes with the request: photos that arrived for it and were never sent. */
function withdrawalEffect(unsentPhotos: number): string {
  const photos =
    unsentPhotos === 1
      ? ', und das gerade angekommene Foto wird gelöscht'
      : ', und die gerade angekommenen Fotos werden gelöscht';
  return `Der Link funktioniert dann nicht mehr${unsentPhotos > 0 ? photos : ''}. Was der Kunde vorher abgeschickt hat, bleibt.`;
}

/** What the office waits for: its text, where the customer stands, a further link, and the way back. */
export function OpenRequest({
  missing,
  words,
  unsentPhotos,
  remind,
  disabled,
  error,
  onFurtherLink,
  onWithdraw,
}: {
  missing: FurtherRequest;
  words: string;
  unsentPhotos: number;
  remind: boolean;
  disabled: boolean;
  error: string | null;
  onFurtherLink: () => void;
  onWithdraw: (request: FurtherRequest) => void;
}) {
  return (
    <div className="grid gap-4 text-sm">
      <div className="grid gap-1">
        <p className="whitespace-pre-wrap wrap-anywhere">{missing.wanted}</p>
        <p className="text-action text-muted-foreground">
          Angefordert am {formatGermanDate(missing.askedAt)}. {words}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={disabled} onClick={onFurtherLink}>
          {remind ? 'Erinnern' : 'Neuer Link'}
        </Button>
        <ConfirmActionDialog
          // Another request in its place closes the confirmation: the office has not read that one.
          key={missing.id}
          trigger={
            <Button type="button" variant="ghost" disabled={disabled} data-focus-key={OPEN_REQUEST_FOCUS}>
              Anforderung zurücknehmen
            </Button>
          }
          title="Anforderung zurücknehmen?"
          description={withdrawalEffect(unsentPhotos)}
          confirmLabel="Zurücknehmen"
          closesAtOnce
          onConfirm={() => onWithdraw(missing)}
        />
      </div>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}

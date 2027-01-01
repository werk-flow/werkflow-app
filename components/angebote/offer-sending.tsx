'use client';

import { ExternalLink } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { PdfFrame, usePdfRead } from '@/components/shared/pdf-frame';
import { useBanner } from '@/components/ui/banner';
import { Button, BUTTON_WIDTH } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { SectionError } from '@/components/ui/section-error';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { sendOffer } from '@/lib/offers/send-actions';
import {
  OFFER_CHANNEL_LABELS,
  OFFER_CHANNELS,
  offerSendBlocker,
  type OfferChannel,
  type OfferDetail,
} from '@/lib/offers/types';
import type { OfferExtraBlock } from '@/lib/orders/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { useKeptRecordGuard } from '@/components/shared/kept-record';
import { OfferExtraFailure } from './offer-extra-note';
import { useOfferUnsaved } from './offer-unsaved';

type SendableOffer = Pick<
  OfferDetail,
  'id' | 'offerNumber' | 'version' | 'contentVersion' | 'sections' | 'validUntil'
>;

const UNSAVED_MESSAGE =
  'Du hast Änderungen an den Positionen, die noch nicht gespeichert sind. Speichere sie zuerst, damit das Angebot sie enthält.';

const SEND_FAILED = 'Das Angebot konnte nicht festgehalten werden. Versuche es erneut.';
const SEND_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  save_failed: SEND_FAILED,
  render_failed:
    'Das PDF konnte nicht erstellt werden. Prüfe die Firmenangaben und das Briefpapier unter Einstellungen.',
  preview_outdated:
    'Seit der Vorschau hat sich etwas geändert, das im PDF steht. Prüfe die neue Vorschau und halte das Angebot dann fest.',
  offer_changed:
    'Jemand hat das Angebot gerade geändert. Lade die Seite neu und prüfe die Vorschau noch einmal.',
  offer_not_editable: 'Das Angebot ist kein Entwurf mehr.',
  offer_not_found: 'Das Angebot gibt es nicht mehr.',
  offer_empty: 'Das Angebot hat noch keine Position. Füge mindestens eine hinzu und speichere.',
  offer_expired:
    'Das Angebot ist nur bis vor heute gültig. Verlängere zuerst „Gültig bis“ unter „Bearbeiten“.',
  order_extra_changed:
    'Der Nachweis zu diesem Nachtrag hat inzwischen eine neue Fassung. Erstelle beim Nachtrag ein neues Nachtragsangebot.',
};

const CHANNEL_FIELD_ID = 'offer-send-channel';

/** „Gesendet per“: how the office says it sent the offer; nothing is preselected. */
function ChannelField({
  channel,
  error,
  onChange,
}: {
  channel: OfferChannel | null;
  error: string | undefined;
  onChange: (channel: OfferChannel | null) => void;
}) {
  return (
    <Field density="form" label="Gesendet per" htmlFor={CHANNEL_FIELD_ID} required error={error}>
      <Select
        value={channel ?? ''}
        onValueChange={(value) => onChange(OFFER_CHANNELS.find((option) => option === value) ?? null)}
      >
        <SelectTrigger id={CHANNEL_FIELD_ID} className="w-full">
          <SelectValue placeholder="Auswählen" />
        </SelectTrigger>
        <SelectContent>
          {OFFER_CHANNELS.map((option) => (
            <SelectItem key={option} value={option}>
              {OFFER_CHANNEL_LABELS[option]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

type PdfPreview = ReturnType<typeof usePdfRead>;

/**
 * „Als gesendet festhalten“ of the PDF `preview` shows: the channel is
 * required, and the send names the preview's hash, so the server files
 * exactly that PDF or refuses with `preview_outdated`, which renders it anew.
 */
function useOfferSend(offer: SendableOffer, preview: PdfPreview, onClose: () => void) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const unsaved = useOfferUnsaved();
  // One key per opening: a press repeated after a lost answer gets the first revision.
  const [attemptKey] = useState(() => crypto.randomUUID());
  const [channel, setChannel] = useState<OfferChannel | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // An earlier press or another tab recorded this draft through another channel, which the page does not show yet.
  const [sentOtherwise, setSentOtherwise] = useState(false);
  const { run, isPending } = usePendingTask();
  // The action's answer carries the page with the sent offer; the dialog stays pending until it is on screen.
  const settle = useSettleOnChange(offer.version);
  const channelError = channel ? undefined : 'Wähle, wie du das Angebot gesendet hast.';
  const submit = () => {
    setAttempted(true);
    if (focusFirstInvalidField({ [CHANNEL_FIELD_ID]: channelError }) || !channel) return;
    // Sending freezes the draft: what the editor holds unsaved would be lost.
    if (unsaved) {
      setError(UNSAVED_MESSAGE);
      return;
    }
    const previewHash = preview.data?.contentHash;
    if (!previewHash) {
      setError('Halte das Angebot fest, sobald die Vorschau zu sehen ist.');
      return;
    }
    void run(async () => {
      setError(null);
      const since = settle.markChange();
      const result = await sendOffer({
        offerId: offer.id,
        expectedVersion: offer.version,
        expectedContentVersion: offer.contentVersion,
        channel,
        previewHash,
        attemptKey,
      }).catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result.error, SEND_FAILURE_MESSAGES, SEND_FAILED) : SEND_FAILED);
        if (result?.error === 'preview_outdated') preview.reload();
        if (result?.error === 'attempt_changed') setSentOtherwise(true);
        return;
      }
      // A view that did not settle already says so; success shows only for a settled view.
      if (await settle.confirmChange(since))
        showBanner({
          variant: 'success',
          message: `${offer.offerNumber} ist als gesendet festgehalten (Revision ${result.revision}). Das PDF liegt bei den Revisionen.`,
        });
      onClose();
    });
  };
  return {
    channel,
    setChannel,
    channelError: attempted ? channelError : undefined,
    error,
    pending: isPending,
    submit,
    dismiss: () => {
      onClose();
      if (sentOtherwise) router.refresh();
    },
  };
}

/**
 * The draft's versions the preview renders. A changed draft renders anew; once the page shows the
 * offer sent, the preview keeps the last draft's PDF while the send settles.
 */
function useDraftVersions(offer: SendableOffer, sendable: boolean): [number, number] {
  const [shown, setShown] = useState({ version: offer.version, contentVersion: offer.contentVersion });
  if (sendable && (shown.version !== offer.version || shown.contentVersion !== offer.contentVersion)) {
    setShown({ version: offer.version, contentVersion: offer.contentVersion });
  }
  return [shown.version, shown.contentVersion];
}

/** Why the offer cannot be sent as it is; a failed read of its Nachtrag brings its retry. */
function sendBlockerNote(offer: SendableOffer, draft: boolean, extraBlock: OfferExtraBlock) {
  if (draft && extraBlock === 'unknown') return <OfferExtraFailure />;
  const reason = !draft
    ? 'offer_not_editable'
    : extraBlock === 'outdated'
      ? 'order_extra_changed'
      : offerSendBlocker(offer, getBusinessTodayIso());
  return reason && <p className="text-sm text-muted-foreground">{SEND_FAILURE_MESSAGES[reason]}</p>;
}

/** The PDF in its own tab once it is there, and the send unless something blocks it. */
function PreviewActions({
  url,
  sendable,
  pending,
}: {
  url: string | undefined;
  sendable: boolean;
  pending: boolean;
}) {
  if (!sendable && !url) return null;
  return (
    <DialogFooter data-pattern-region="actions" className="shrink-0 border-t pt-4">
      {url && (
        <Button variant="outline" className={BUTTON_WIDTH['form-submit']} asChild>
          <a href={url} target="_blank" rel="noreferrer">
            <ExternalLink className="size-4" />
            In neuem Tab öffnen
          </a>
        </Button>
      )}
      {sendable && (
        <Button size="form-submit" pending={pending} type="submit" disabled={pending}>
          Als gesendet festhalten
        </Button>
      )}
    </DialogFooter>
  );
}

/**
 * The saved draft as the PDF its customer gets, rendered by the server, and
 * „Als gesendet festhalten“ below it: the office names how it sent the offer,
 * and the server files exactly the PDF shown here, or refuses when its
 * rendering changed since. WerkFlow sends nothing itself.
 */
export function OfferPreviewDialog({
  offer,
  sendable,
  extraBlock,
  onClose,
}: {
  offer: SendableOffer;
  sendable: boolean;
  /** Why its Nachtrag keeps the offer from being sent. */
  extraBlock: OfferExtraBlock;
  onClose: () => void;
}) {
  const preview = usePdfRead({
    path: `/api/angebote/vorschau?angebot=${offer.id}`,
    deps: useDraftVersions(offer, sendable),
    failureMessage: 'Die Vorschau konnte nicht erstellt werden.',
  });
  const send = useOfferSend(offer, preview, onClose);
  const unsaved = useOfferUnsaved();
  const guard = useKeptRecordGuard(send.submit);
  // The own send keeps its controls while it settles; any other offer that is no draft has none.
  const blocker = sendBlockerNote(offer, sendable || send.pending, extraBlock);
  return (
    <Dialog open onOpenChange={(open) => !open && send.dismiss()} pending={send.pending}>
      <DialogContent data-pattern="dialog" size="form">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            guard.onWrite();
          }}
          className="contents"
          noValidate
        >
          <DialogHeader data-pattern-region="header" className="text-left">
            <DialogTitle className="pr-8">Vorschau {offer.offerNumber}</DialogTitle>
            <DialogDescription>
              So bekommt dein Kunde das Angebot, wenn du es heute als gesendet festhältst. Die Vorschau zeigt
              den gespeicherten Stand. WerkFlow verschickt nichts: Du hältst fest, wie du es selbst gesendet
              hast, und genau dieses PDF wird abgelegt und lässt sich danach nicht mehr ändern.
            </DialogDescription>
          </DialogHeader>
          <DialogBody
            data-pattern-region="body"
            className="space-y-4 pb-5"
            // A blocked draft's body holds no control (the frame is out of the tab order), so
            // the body itself takes focus and the keyboard can scroll it (WCAG 2.1.1).
            role={blocker ? 'region' : undefined}
            aria-label={blocker ? `Vorschau ${offer.offerNumber}` : undefined}
            tabIndex={blocker ? 0 : undefined}
          >
            {blocker}
            {preview.failure ? (
              <SectionError failure={preview.failure} />
            ) : (
              <PdfFrame
                url={preview.data?.url}
                title={`Vorschau ${offer.offerNumber}`}
                loadingLabel="Vorschau wird erstellt."
              />
            )}
            {!blocker && (
              <>
                {unsaved && <p className="text-sm text-muted-foreground">{UNSAVED_MESSAGE}</p>}
                <ChannelField channel={send.channel} error={send.channelError} onChange={send.setChannel} />
              </>
            )}
          </DialogBody>
          {!blocker && guard.feedback}
          {!blocker && <ErrorText>{send.error}</ErrorText>}
          <PreviewActions url={preview.data?.url} sendable={!blocker} pending={send.pending} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

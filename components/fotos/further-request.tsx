'use client';

import { Check, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useServerAction } from '@/hooks/use-server-action';
import type { CustomerActions, CustomerBusiness, CustomerPhotoName } from '@/lib/photo-cases/customer-client';
import { readCustomerDraft, writeCustomerDraft } from '@/lib/photo-cases/customer-draft';
import { CUSTOMER_TEXT_LIMITS } from '@/lib/photo-cases/customer-form';
import { describeSendFailure } from '@/lib/photo-cases/customer-messages';
import { FURTHER_SLOTS, FURTHER_TOPIC } from '@/lib/photo-cases/customer-motifs';
import type { CustomerPhoto, PhotoWishes } from '@/lib/photo-cases/photo-wishes';
import { shrinkPhoto } from '@/lib/photo-cases/shrink-photo';
import { RoomFor } from './contact-step';
import { GasWarning, GuestFrame } from './guest-frame';
import { NothingMissing, Received } from './link-outcome';
import { PhotoInput, TakenPhoto } from './photo-step';
import { useCustomerPhotos } from './use-customer-photos';
import { useFocusOnMain } from './use-focus-on-main';

const NOTHING_ENTERED = 'Bitte fügen Sie ein Foto hinzu oder schreiben Sie etwas.';
const KEEP_OPEN = 'Bitte lassen Sie die Seite offen.';

const motifOf = (slot: string): Omit<CustomerPhotoName, 'id'> => ({ topic: FURTHER_TOPIC, slot });
const photosOf = (photos: PhotoWishes): CustomerPhoto[] =>
  FURTHER_SLOTS.flatMap((slot) => photos.photoOf(motifOf(slot)) ?? []);

/** Where one photo stands, with what helps and the way to take it back. */
function PhotoRow({
  title,
  photo,
  disabled,
  onRetry,
  onReplace,
  onRemove,
}: {
  title: string;
  photo: CustomerPhoto;
  disabled: boolean;
  onRetry: () => void;
  onReplace: () => void;
  onRemove: () => void;
}) {
  const { picture, state, remedy } = photo;
  const locked = disabled || state === 'uploading';
  const failed = state === 'failed';
  return (
    <li className="flex gap-3 py-3 first:pt-0">
      <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
        {picture ? (
          <TakenPhoto picture={picture} title={title} className="object-cover" />
        ) : (
          // After a reload the picture is gone from the phone, and the page never gets it back.
          state === 'stored' && <Check aria-hidden="true" className="size-6 text-success" />
        )}
      </div>
      <div className="grid min-w-0 flex-1 gap-2 text-sm">
        {failed ? (
          <ErrorText>
            {title}: {photo.error}
          </ErrorText>
        ) : (
          <p role="status" className="flex min-h-5 items-center gap-2">
            {state === 'uploading' && <Spinner />}
            {title} {state === 'uploading' ? 'wird übertragen.' : 'ist da.'}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {remedy === 'retry' && (
            <Button type="button" size="sm" variant="outline" disabled={locked} onClick={onRetry}>
              <RotateCw aria-hidden="true" />
              Noch einmal übertragen
            </Button>
          )}
          {remedy === 'another' && (
            <Button type="button" size="sm" variant="outline" disabled={locked} onClick={onReplace}>
              Anderes Foto
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={`${title} entfernen`}
            disabled={locked}
            onClick={onRemove}
          >
            Entfernen
          </Button>
        </div>
      </div>
    </li>
  );
}

/** A photo the customer took back and the server still holds: it stays named, with the way to take it back again. */
function UndeletedRow({
  title,
  isRemoving,
  disabled,
  onRetry,
}: {
  title: string;
  isRemoving: boolean;
  disabled: boolean;
  onRetry: () => void;
}) {
  return (
    <li className="grid gap-2 py-3 text-sm first:pt-0">
      {isRemoving ? (
        <p role="status" className="flex min-h-5 items-center gap-2">
          <Spinner />
          {title} wird noch entfernt.
        </p>
      ) : (
        <ErrorText>{title} ist noch nicht entfernt, das holt die Seite beim Absenden nach.</ErrorText>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="justify-self-start"
        disabled={disabled || isRemoving}
        onClick={onRetry}
      >
        <RotateCw aria-hidden="true" />
        Noch einmal entfernen
      </Button>
    </li>
  );
}

/** Any photos the customer likes, one after the other, without a motif to follow. */
function FreePhotos({ photos, disabled }: { photos: PhotoWishes; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  /** The photo that another one replaces; without it the next free place is filled. */
  const replaced = useRef<string | null>(null);
  const shown = FURTHER_SLOTS.map(motifOf).filter(
    (motif) => photos.photoOf(motif) ?? photos.undeletedOf(motif),
  );
  const free = FURTHER_SLOTS.find((slot) => !photos.isTaken(motifOf(slot))) ?? null;
  const main = useFocusOnMain(
    [free, ...shown.map((motif) => `${photos.photoOf(motif)?.id}:${photos.progressOf(motif)}`)].join(),
  );
  const pick = (slot: string | null) => {
    replaced.current = slot;
    input.current?.click();
  };
  return (
    <>
      {shown.length > 0 && (
        <ul className="mb-3 divide-y">
          {shown.map((motif, index) => {
            const photo = photos.photoOf(motif);
            const row = { title: `Foto ${index + 1}`, disabled };
            return photo ? (
              <PhotoRow
                key={motif.slot}
                {...row}
                photo={photo}
                onRetry={() => photos.retry(photo)}
                onReplace={() => pick(motif.slot)}
                onRemove={() => photos.remove(motif)}
              />
            ) : (
              <UndeletedRow
                key={motif.slot}
                {...row}
                isRemoving={photos.progressOf(motif) === 'removing'}
                onRetry={() => photos.remove(motif)}
              />
            );
          })}
        </ul>
      )}
      <PhotoInput
        input={input}
        onChoose={(file) => {
          const slot = replaced.current ?? free;
          if (slot) photos.choose(motifOf(slot), () => shrinkPhoto(file));
        }}
      />
      <Button
        ref={main}
        type="button"
        size="form-submit"
        variant="outline"
        className="w-full"
        disabled={disabled || !free}
        onClick={() => pick(null)}
      >
        Foto aufnehmen oder auswählen
      </Button>
    </>
  );
}

type Outcome = { kind: 'sent'; repeated: boolean } | { kind: 'withdrawn' };

/** Sends the text with every photo the page shows, once all of them arrived. */
function useAnswer(
  token: string,
  requestId: string,
  photos: PhotoWishes,
  answer: CustomerActions['answer'],
  onEnd: (outcome: Outcome) => void,
) {
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(async (text: string) => {
    const undeleted = await photos.settle(FURTHER_TOPIC);
    const missing = photos.missingOf(FURTHER_TOPIC);
    const code =
      undeleted ??
      (missing.some(({ remedy }) => remedy === 'unwanted') ? 'photo_case_withdrawn' : null) ??
      (missing.length > 0 ? 'photo_missing' : null);
    if (code) return { success: false as const, error: code };
    const sent = await answer(token, { requestId, text, photoIds: photosOf(photos).map(({ id }) => id) });
    if (!sent.success && sent.error === 'photo_missing') photos.lose(FURTHER_TOPIC);
    return sent;
  });
  return {
    error,
    isPending,
    send: async (typed: string) => {
      const text = typed.trim();
      if (!text && photosOf(photos).length === 0) return setError(NOTHING_ENTERED);
      setError(null);
      const sent = await run(text);
      if (sent.success) onEnd({ kind: 'sent', repeated: sent.repeated });
      else if (sent.error === 'photo_case_withdrawn') onEnd({ kind: 'withdrawn' });
      else setError(describeSendFailure(sent.error));
    },
  };
}

/**
 * What the last press started or why it sent nothing. From the first press on it keeps its place: without it the button
 * would move between two taps.
 */
function SendNotice({
  isPending,
  uploading,
  error,
}: {
  isPending: boolean;
  uploading: boolean;
  error: string | null;
}) {
  return (
    <RoomFor texts={<p>{describeSendFailure('unavailable')}</p>}>
      {isPending ? (
        <p className="col-start-1 row-start-1">
          {uploading ? 'Sobald die Fotos da sind, wird alles abgesendet.' : 'Ihre Angaben werden gesendet.'}{' '}
          {KEEP_OPEN}
        </p>
      ) : (
        <ErrorText className="col-start-1 row-start-1">{error}</ErrorText>
      )}
    </RoomFor>
  );
}

type FurtherRequestProps = {
  token: string;
  business: CustomerBusiness;
  /** What is missing, in the office's words: plain text, whatever it holds. */
  request: { id: string; text: string };
  stored: readonly CustomerPhotoName[];
  actions: CustomerActions;
};

/** What the office asked for after the first sending. The page shows nothing of what was sent before. */
export function FurtherRequest({ token, business, request, stored, actions }: FurtherRequestProps) {
  const [draft] = useState(() => readCustomerDraft(token));
  const [text, setText] = useState(draft.text);
  /** The office replaced the question while the page was gone: the words belong to the one before. */
  const isEarlier =
    text !== '' && text === draft.text && draft.requestId !== undefined && draft.requestId !== request.id;
  const requestId = isEarlier ? draft.requestId : request.id;
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  /** From the first press on the notice keeps its room, so the button stays where it was. */
  const [hasNotice, setHasNotice] = useState(false);
  const { photos, unsettled } = useCustomerPhotos(token, stored, draft.unsettled, actions);
  const { error, isPending, send } = useAnswer(token, request.id, photos, actions.answer, setOutcome);
  const submit = useFocusOnMain(isPending);
  const isSent = outcome?.kind === 'sent';
  const chosen = photosOf(photos);
  const hasFurtherPhoto = chosen.length > 0;
  useEffect(
    () =>
      writeCustomerDraft(token, isSent ? null : { ...draft, text, requestId, hasFurtherPhoto, unsettled }),
    [token, draft, text, requestId, hasFurtherPhoto, unsettled, isSent],
  );
  if (outcome?.kind === 'sent') return <Received business={business} moved repeated={outcome.repeated} />;
  if (outcome) return <NothingMissing business={business} unsent={text} moved />;
  return (
    <GuestFrame title="Es fehlt noch etwas" above={<GasWarning />} business={business}>
      <div className="space-y-2 text-sm">
        <p>{business.name} braucht noch etwas von Ihnen:</p>
        <p className="rounded-lg bg-panel p-4 whitespace-pre-wrap">{request.text}</p>
      </div>
      <form
        noValidate
        className="space-y-6"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          setHasNotice(true);
          void send(text);
        }}
      >
        <Section
          title="Fotos"
          note={`Bitte ohne Personen und ohne Papiere. Bis zu ${FURTHER_SLOTS.length} Fotos.`}
          state={{ kind: 'ready', content: <FreePhotos photos={photos} disabled={isPending} /> }}
        />
        <Field
          density="form"
          label="Möchten Sie etwas dazu schreiben?"
          description={
            isEarlier
              ? 'Das haben Sie zur vorigen Frage geschrieben. Bitte prüfen Sie, ob es noch passt.'
              : 'Ein Satz genügt. Mit dem Mikrofon auf Ihrer Tastatur können Sie ihn auch sprechen.'
          }
        >
          <Textarea
            value={text}
            maxLength={CUSTOMER_TEXT_LIMITS.text}
            disabled={isPending}
            onChange={(event) => setText(event.target.value)}
          />
        </Field>
        <div aria-live="polite" className="empty:hidden">
          {hasNotice && (
            <SendNotice
              isPending={isPending}
              uploading={chosen.some(({ state }) => state === 'uploading')}
              error={error === NOTHING_ENTERED && (text.trim() || hasFurtherPhoto) ? null : error}
            />
          )}
        </div>
        <Button
          ref={submit}
          type="submit"
          size="form-submit"
          className="w-full min-w-32 md:w-auto"
          pending={isPending}
        >
          Absenden
        </Button>
      </form>
    </GuestFrame>
  );
}

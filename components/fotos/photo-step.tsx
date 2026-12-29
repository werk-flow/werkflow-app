'use client';

import { Check, CircleAlert, RotateCw, TriangleAlert } from 'lucide-react';
import { useCallback, useRef, useState, type RefObject } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Spinner } from '@/components/ui/spinner';
import { TextLink } from '@/components/ui/text-link';
import type { CustomerBusiness } from '@/lib/photo-cases/customer-client';
import type { PhotoTopic } from '@/lib/photo-cases/customer-form';
import { askForBetterPhoto } from '@/lib/photo-cases/customer-messages';
import { PHOTO_MOTIFS, type PhotoMotif } from '@/lib/photo-cases/customer-motifs';
import { flawOf, type PhotoVerdict } from '@/lib/photo-cases/photo-check';
import type { CustomerPhoto, PhotoWishes } from '@/lib/photo-cases/photo-wishes';
import { shrinkPhoto } from '@/lib/photo-cases/shrink-photo';
import { phoneHref } from '@/lib/ui/contact-links';
import { cn } from '@/lib/utils';
import { GuestFrame, StepActions } from './guest-frame';
import { PhotoExample } from './photo-example';
import { useFocusOnMain } from './use-focus-on-main';

/** The customer's own photo, from the bytes on the phone. */
export function TakenPhoto({
  picture,
  title,
  className,
}: {
  picture: Blob;
  title: string;
  className?: string;
}) {
  const show = useCallback(
    (image: HTMLImageElement | null) => {
      if (!image) return;
      const address = URL.createObjectURL(picture);
      image.src = address;
      return () => URL.revokeObjectURL(address);
    },
    [picture],
  );
  // eslint-disable-next-line @next/next/no-img-element -- an object URL of bytes on this device; next/image cannot load it
  return <img ref={show} alt={`Ihr Foto: ${title}`} className={cn('size-full object-contain', className)} />;
}

/** What the check of a stored photo said: it asks once for a better one, or says nothing against it. */
function StoredPhotoState({ verdict, motif }: { verdict: PhotoVerdict | undefined; motif: PhotoMotif }) {
  const flaw = flawOf(verdict);
  if (flaw)
    return (
      <>
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 self-start text-warning-text" />
        {askForBetterPhoto(motif, flaw)}
      </>
    );
  return (
    <>
      <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 self-start text-success" />
      {verdict === 'lesbar' ? 'Dieses Foto ist da und gut zu erkennen.' : 'Dieses Foto ist da.'}
    </>
  );
}

/** What the photo is at. During another try the reason of the failure only keeps its place, so nothing jumps. */
function PhotoState({
  motif,
  photo,
  undeleted,
  phone,
}: {
  motif: PhotoMotif;
  photo: CustomerPhoto | undefined;
  undeleted: boolean;
  phone: CustomerBusiness['phone'];
}) {
  const failed = Boolean(photo?.error) && photo?.state !== 'uploading';
  const isWorking = photo?.state === 'uploading' || photo?.check === 'running';
  return (
    <div className="grid">
      <ErrorText className={cn('col-start-1 row-start-1 flex items-start gap-1.5', !failed && 'invisible')}>
        {photo?.error && (
          <>
            <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {photo.error}
              {photo.remedy === 'limit' && phone && (
                <>
                  {' '}
                  <TextLink href={phoneHref(phone)}>Oder rufen Sie an.</TextLink>
                </>
              )}
            </span>
          </>
        )}
      </ErrorText>
      {!failed && (
        <p
          role="status"
          className="col-start-1 row-start-1 flex min-h-5 items-start gap-2 self-start text-sm"
        >
          {/* One spinner for both: a new one would stay hidden for its first second again. */}
          {isWorking && (
            <>
              <Spinner className="mt-0.5 shrink-0" />
              {photo?.state === 'uploading'
                ? 'Wird übertragen. Sie können weitergehen.'
                : 'Dieses Foto ist da und wird noch geprüft.'}
            </>
          )}
          {photo?.state === 'stored' && photo.check !== 'running' && (
            <StoredPhotoState verdict={photo.check} motif={motif} />
          )}
          {!photo &&
            (undeleted
              ? 'Das Foto ist noch nicht entfernt, das holt die Seite beim Absenden nach.'
              : 'Bitte ohne Personen und ohne Papiere. Eine KI prüft gleich, ob alles zu erkennen ist.')}
        </p>
      )}
    </div>
  );
}

/** Opens the phone's own dialog for one photo; a button of the page presses it. */
export function PhotoInput({
  input,
  onChoose,
}: {
  input: RefObject<HTMLInputElement | null>;
  onChoose: (file: File) => void;
}) {
  return (
    <input
      ref={input}
      type="file"
      // Without `capture` the phone offers its camera and its gallery.
      accept="image/*"
      data-testid="customer-photo-input"
      tabIndex={-1}
      aria-hidden="true"
      className="sr-only"
      onChange={(event) => {
        const file = event.target.files?.[0];
        // Choosing the same photo again must fire again.
        event.target.value = '';
        if (file) onChoose(file);
      }}
    />
  );
}

type PhotoWays = {
  onRetry: (photo: CustomerPhoto) => void;
  onRemove: () => void;
  onNext: () => void;
  onBack: () => void;
};

/**
 * What helps stands filled on top, what concerns the photo below it, then the ways on and back. An upload or a check
 * ends while a finger is on its way: „Anderes Foto“ and „Foto entfernen“ never stand where a button could be pressed
 * until then, and the answer of a check changes no button at all.
 */
function PhotoActions({
  photo,
  onPick,
  onRetry,
  onRemove,
  onNext,
  onBack,
}: PhotoWays & { photo: CustomerPhoto | undefined; onPick: () => void }) {
  const main = useFocusOnMain(photo);
  const remedy = photo?.remedy;
  const uploading = photo?.state === 'uploading';
  const next = !photo ? 'Ohne Foto weiter' : remedy ? 'Trotzdem weiter' : 'Weiter';
  let help: { label: string; act: () => void } | null = null;
  if (!photo) help = { label: 'Foto aufnehmen oder auswählen', act: onPick };
  else if (remedy === 'retry') help = { label: 'Noch einmal übertragen', act: () => onRetry(photo) };
  else if (remedy === 'another') help = { label: 'Anderes Foto wählen', act: onPick };
  return (
    <StepActions>
      <Button
        ref={main}
        size="form-submit"
        disabled={uploading && remedy === 'retry'}
        onClick={help?.act ?? onNext}
      >
        {remedy === 'retry' && <RotateCw aria-hidden="true" />}
        {help?.label ?? next}
      </Button>
      {photo && (
        <div className={cn('flex gap-2 max-md:*:flex-1', remedy && 'md:basis-full')}>
          {(!remedy || remedy === 'retry') && (
            <Button size="form-submit" variant="outline" disabled={uploading} onClick={onPick}>
              Anderes Foto
            </Button>
          )}
          <Button size="form-submit" variant="outline" disabled={uploading} onClick={onRemove}>
            Foto entfernen
          </Button>
        </div>
      )}
      {help && (
        <Button size="form-submit" variant="outline" onClick={onNext}>
          {next}
        </Button>
      )}
      <Button size="form-submit" variant="ghost" onClick={onBack}>
        Zurück
      </Button>
    </StepActions>
  );
}

/** One guided photo: taken or chosen in the phone's own dialog, left out, sent again or taken back. */
function PhotoStep({
  motif,
  photo,
  undeleted,
  phone,
  onChoose,
  onNext,
  ...ways
}: Omit<PhotoWays, 'onNext'> & {
  motif: PhotoMotif;
  photo: CustomerPhoto | undefined;
  undeleted: boolean;
  phone: CustomerBusiness['phone'];
  onChoose: (file: File) => void;
  /** Told when the step opened, on the clock of `performance.now()`. */
  onNext: (openedAt: number) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [openedAt] = useState(() => performance.now());
  return (
    <div className="space-y-4">
      <p className="text-sm">{motif.instruction}</p>
      {/* One height for both: a longer sentence takes its lines from the picture, not from the place of the buttons. */}
      <div className="flex h-57 flex-col gap-4">
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg border bg-muted">
          {photo?.picture ? (
            <TakenPhoto picture={photo.picture} title={motif.title} />
          ) : (
            <PhotoExample example={motif.example} />
          )}
        </div>
        <PhotoState motif={motif} photo={photo} undeleted={undeleted} phone={phone} />
      </div>
      <PhotoInput input={input} onChoose={onChoose} />
      <PhotoActions
        photo={photo}
        onPick={() => input.current?.click()}
        onNext={() => onNext(openedAt)}
        {...ways}
      />
    </div>
  );
}

/** The step of one photo of the topic, from 0, with the way to the photos beside it. */
export function GuidedPhoto({
  topic,
  index,
  photos,
  business,
  moved,
  onShow,
  onBack,
  onDone,
}: {
  topic: PhotoTopic;
  index: number;
  photos: PhotoWishes;
  business: CustomerBusiness;
  moved: boolean;
  onShow: (index: number) => void;
  onBack: () => void;
  onDone: () => void;
}) {
  const motifs = PHOTO_MOTIFS[topic];
  const motif = motifs[index];
  if (!motif) return null;
  const { slot, title } = motif;
  return (
    <GuestFrame title={`Foto ${index + 1} von ${motifs.length}: ${title}`} business={business} moved={moved}>
      <PhotoStep
        key={slot}
        motif={motif}
        photo={photos.photoOf({ topic, slot })}
        undeleted={photos.undeletedOf({ topic, slot })}
        phone={business.phone}
        onChoose={(file) => photos.choose({ topic, slot }, () => shrinkPhoto(file))}
        onRetry={(photo) => photos.retry(photo)}
        onRemove={() => photos.remove({ topic, slot })}
        onNext={(openedAt) => {
          photos.goOn({ topic, slot }, openedAt);
          if (index + 1 < motifs.length) onShow(index + 1);
          else onDone();
        }}
        onBack={() => (index > 0 ? onShow(index - 1) : onBack())}
      />
    </GuestFrame>
  );
}

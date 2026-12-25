'use client';

import { Check, RotateCw } from 'lucide-react';
import { useCallback, useRef } from 'react';

import { phoneHref } from '@/components/on-call/on-call-labels';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Spinner } from '@/components/ui/spinner';
import { TextLink } from '@/components/ui/text-link';
import type { CustomerBusiness } from '@/lib/photo-cases/customer-client';
import type { PhotoTopic } from '@/lib/photo-cases/customer-form';
import { PHOTO_MOTIFS, type PhotoMotif } from '@/lib/photo-cases/customer-motifs';
import { GuestFrame, StepActions } from './guest-frame';
import { PhotoExample } from './photo-example';
import type { CustomerPhoto, CustomerPhotos } from './use-customer-photos';

/** The customer's own photo, from the bytes on the phone. */
function TakenPhoto({ picture, title }: { picture: Blob; title: string }) {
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
  return <img ref={show} alt={`Ihr Foto: ${title}`} className="size-full object-contain" />;
}

function PhotoState({
  photo,
  phone,
}: {
  photo: CustomerPhoto | undefined;
  phone: CustomerBusiness['phone'];
}) {
  if (photo?.error)
    return (
      <ErrorText field className="mt-0 items-start text-sm font-normal [&>svg]:mt-0.5">
        <span>
          {photo.error}
          {photo.remedy === 'limit' && phone && (
            <>
              {' '}
              <TextLink href={phoneHref(phone)}>Oder rufen Sie an.</TextLink>
            </>
          )}
        </span>
      </ErrorText>
    );
  return (
    <p role="status" className="flex min-h-5 items-center gap-2 text-sm">
      {photo?.state === 'uploading' && (
        <>
          <Spinner />
          Wird übertragen. Sie können weitergehen.
        </>
      )}
      {photo?.state === 'stored' && (
        <>
          <Check aria-hidden="true" className="size-4 shrink-0 text-success" />
          Dieses Foto ist da.
        </>
      )}
      {!photo && 'Bitte ohne Personen auf dem Bild.'}
    </p>
  );
}

type PhotoWays = {
  onRetry: (photo: CustomerPhoto) => void;
  onRemove: (photo: CustomerPhoto) => void;
  onNext: () => void;
  onBack: () => void;
};

/**
 * What helps stands filled on top, the way on without the photo below it, then what concerns the photo itself. Every
 * failure and every further try keeps these places.
 */
function PhotoActions({
  photo,
  onPick,
  onRetry,
  onRemove,
  onNext,
  onBack,
}: PhotoWays & { photo: CustomerPhoto | undefined; onPick: () => void }) {
  const remedy = photo?.remedy;
  const retrying = remedy === 'retry' && photo?.state === 'uploading';
  const helps = !photo || remedy === 'retry' || remedy === 'another';
  return (
    <StepActions>
      {photo && remedy === 'retry' && (
        <Button size="form-submit" pending={retrying} onClick={() => onRetry(photo)}>
          <RotateCw aria-hidden="true" />
          Noch einmal übertragen
        </Button>
      )}
      {(!photo || remedy === 'another') && (
        <Button size="form-submit" onClick={onPick}>
          {photo ? 'Anderes Foto wählen' : 'Foto aufnehmen oder auswählen'}
        </Button>
      )}
      <Button size="form-submit" variant={helps ? 'outline' : 'default'} onClick={onNext}>
        {!photo || remedy ? 'Trotzdem weiter' : 'Weiter'}
      </Button>
      {photo && remedy && (
        // The picture that is on its way cannot be taken back or replaced before its answer.
        <div className="flex gap-2 md:basis-full max-md:*:flex-1">
          {remedy === 'retry' && (
            <Button variant="ghost" disabled={retrying} onClick={onPick}>
              Anderes Foto
            </Button>
          )}
          <Button variant="ghost" disabled={retrying} onClick={() => onRemove(photo)}>
            Foto entfernen
          </Button>
        </div>
      )}
      {photo?.state === 'stored' && (
        <Button size="form-submit" variant="outline" onClick={() => onRemove(photo)}>
          Foto entfernen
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
  phone,
  onChoose,
  ...ways
}: PhotoWays & {
  motif: PhotoMotif;
  photo: CustomerPhoto | undefined;
  phone: CustomerBusiness['phone'];
  onChoose: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-4">
      <p className="text-sm">{motif.instruction}</p>
      <div className="flex h-48 items-center justify-center overflow-hidden rounded-lg border bg-muted">
        {photo?.picture ? (
          <TakenPhoto picture={photo.picture} title={motif.title} />
        ) : (
          <PhotoExample example={motif.example} />
        )}
      </div>
      <PhotoState photo={photo} phone={phone} />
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
      <PhotoActions photo={photo} onPick={() => input.current?.click()} {...ways} />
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
  photos: CustomerPhotos;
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
        phone={business.phone}
        onChoose={(file) => photos.choose({ topic, slot }, file)}
        onRetry={photos.retry}
        onRemove={(photo) => void photos.remove(photo)}
        onNext={() => (index + 1 < motifs.length ? onShow(index + 1) : onDone())}
        onBack={() => (index > 0 ? onShow(index - 1) : onBack())}
      />
    </GuestFrame>
  );
}

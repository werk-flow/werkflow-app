'use client';

import { useState } from 'react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { PlainButton } from '@/components/ui/plain-button';
import { Skeleton } from '@/components/ui/skeleton';
import { useServerAction } from '@/hooks/use-server-action';
import { readInBackground } from '@/lib/data/background-read-client';
import type { CasePhoto } from '@/lib/photo-cases/case-page';

const lazyPhotoViewer = lazyDialog(() =>
  import('@/components/ui/photo-viewer').then((mod) => mod.PhotoViewer),
);

const GRID_CLASS = 'grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4';
const PICTURE_CLASS = 'flex aspect-square w-full overflow-hidden rounded-lg bg-muted';

/**
 * The address the photo is shown from. A photo that shows keeps its address when a refresh brings a new one, so it
 * never loads twice; a failed one takes the new address, or asks for one.
 */
function usePhotoAddress(organizationId: string, { documentId, url }: CasePhoto) {
  const [image, setImage] = useState({ given: url, address: url });
  if (image.given !== url) setImage({ given: url, address: image.address ?? url });
  const { run, isPending } = useServerAction(async () => {
    // The background read never rejects; a failed one leaves the tile and its retry.
    const answer = await readInBackground('document-view-url', { organizationId, documentId });
    if (answer.success) setImage((current) => ({ ...current, address: answer.signedUrl }));
  });
  return {
    address: image.address,
    failed: () => setImage((current) => ({ ...current, address: null })),
    retry: () => void run(),
    retrying: isPending,
  };
}

/** The original as a square; a press opens it full screen. A failure in either place ends both. */
function Picture({
  title,
  address,
  focusKey,
  onFailed,
}: {
  title: string;
  address: string;
  focusKey: string;
  onFailed: () => void;
}) {
  const [viewing, setViewing] = useState(false);
  return (
    <>
      <PlainButton
        aria-label={`${title} groß ansehen`}
        data-focus-key={focusKey}
        className={PICTURE_CLASS}
        focusAppearance="surface"
        onPointerEnter={lazyPhotoViewer.preload}
        onPointerDown={lazyPhotoViewer.preload}
        onFocus={lazyPhotoViewer.preload}
        onClick={() => setViewing(true)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL; next/image cannot load or cache it */}
        <img
          // A photo that failed before the page took over sends no further event.
          ref={(element) => {
            if (element?.complete && element.naturalWidth === 0) onFailed();
          }}
          src={address}
          alt={title}
          onError={onFailed}
          className="size-full object-cover"
        />
      </PlainButton>
      <lazyPhotoViewer.Dialog
        open={viewing}
        onOpenChange={setViewing}
        src={address}
        alt={title}
        title={title}
        onError={onFailed}
      />
    </>
  );
}

const GONE_WORDS: Readonly<Record<NonNullable<CasePhoto['gone']>, string>> = {
  trash: 'Dieses Foto liegt im Papierkorb.',
  replaced: 'Dieses Foto wurde ersetzt. Die neue Version liegt bei der Anfrage.',
};

function PhotoReading({ reading }: Pick<CasePhoto, 'reading'>) {
  if (!reading) return null;
  if (typeof reading === 'string') return <p className="mt-1 text-action text-muted-foreground">{reading}</p>;
  return (
    <dl className="mt-2 grid gap-1.5 wrap-anywhere">
      {reading.map(({ label, value }) => (
        <div key={label}>
          <dt className="mb-1 text-xs font-medium text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function CasePhotoTile({ organizationId, photo }: { organizationId: string; photo: CasePhoto }) {
  const { address, failed, retry, retrying } = usePhotoAddress(organizationId, photo);
  // The full screen of a photo that failed gives the focus back to its tile, which holds the retry by then.
  const focusKey = `fall-foto:${photo.documentId}`;
  return (
    <li className="min-w-0 text-sm">
      {photo.gone || !address ? (
        <div className={`${PICTURE_CLASS} flex-col items-start justify-center gap-2 p-3 text-action`}>
          {photo.gone ? (
            <p>{GONE_WORDS[photo.gone]}</p>
          ) : (
            <>
              <ErrorText>Das Foto konnte nicht geladen werden.</ErrorText>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-focus-key={focusKey}
                pending={retrying}
                onClick={retry}
              >
                Erneut versuchen
              </Button>
            </>
          )}
        </div>
      ) : (
        <Picture key={address} title={photo.title} address={address} focusKey={focusKey} onFailed={failed} />
      )}
      <p className="mt-2 font-semibold">{photo.title}</p>
      {photo.note && <p className="mt-0.5 text-action text-muted-foreground">{photo.note}</p>}
      <PhotoReading reading={photo.reading} />
    </li>
  );
}

/** The customer's photos, and the motifs without one. */
export function CasePhotos({
  organizationId,
  photos,
  missing = [],
  empty = 'Zu diesem Fall gibt es kein Foto.',
}: {
  organizationId: string;
  photos: readonly CasePhoto[];
  missing?: readonly string[];
  empty?: string;
}) {
  if (photos.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <>
      <ul className={GRID_CLASS}>
        {photos.map((photo) => (
          <CasePhotoTile key={photo.documentId} organizationId={organizationId} photo={photo} />
        ))}
      </ul>
      {missing.length > 0 && (
        <p className="mt-4 text-action text-muted-foreground">Ohne Foto: {missing.join(', ')}.</p>
      )}
    </>
  );
}

/** Two photos, which fill a row on a phone, and the motifs without one. */
export function CasePhotosSkeleton() {
  return (
    <>
      <div className={GRID_CLASS}>
        {[1, 2].map((photo) => (
          <div key={photo}>
            <Skeleton className="aspect-square w-full rounded-lg" />
            <div className="mt-2 flex h-5 items-center">
              <Skeleton className="h-3.5 w-2/3" />
            </div>
            <div className="mt-0.5 flex h-5 items-center">
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 flex h-5 items-center">
        <Skeleton className="h-3 w-1/2" />
      </div>
    </>
  );
}

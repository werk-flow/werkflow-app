'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { CustomerActions, CustomerPhotoName } from '@/lib/photo-cases/customer-client';
import type { PhotoTopic } from '@/lib/photo-cases/customer-form';
import {
  describePhotoRemovalFailure,
  photoFailure,
  type PhotoRemedy,
} from '@/lib/photo-cases/customer-messages';
import { shrinkPhoto } from '@/lib/photo-cases/shrink-photo';

/** One photo of the page. Its picture stays on the phone: after a reload only the tick is left. */
export type CustomerPhoto = CustomerPhotoName & {
  state: 'uploading' | 'stored' | 'failed';
  picture?: Blob;
  error?: string | undefined;
  /** What helps after a failure. It stays with its reason during another try, so nothing on the page moves. */
  remedy?: PhotoRemedy | undefined;
};

type Motif = Pick<CustomerPhotoName, 'topic' | 'slot'>;
const showsMotif =
  ({ topic, slot }: Motif) =>
  (photo: CustomerPhoto): boolean =>
    photo.topic === topic && photo.slot === slot;

/** Sends every photo the lost connection stopped again as soon as there is one. */
function useRetryWhenOnline(photos: readonly CustomerPhoto[], retry: (photo: CustomerPhoto) => void): void {
  useEffect(() => {
    const retryLost = () =>
      photos.filter(({ state, remedy }) => state === 'failed' && remedy === 'retry').forEach(retry);
    window.addEventListener('online', retryLost);
    return () => window.removeEventListener('online', retryLost);
  }, [photos, retry]);
}

/**
 * The photos of one case while the customer goes on: each uploads on its own, one that did not arrive is sent again
 * under its id when the connection returns, and a new one takes the place of the last one of its motif.
 */
export function useCustomerPhotos(
  token: string,
  stored: readonly CustomerPhotoName[],
  { storePhoto, removePhoto }: Pick<CustomerActions, 'storePhoto' | 'removePhoto'>,
) {
  const [photos, setPhotos] = useState<CustomerPhoto[]>(() =>
    stored.map((photo) => ({ ...photo, state: 'stored' })),
  );
  /** The uploads that still run, by the photo's id, each with whether it arrived. */
  const running = useRef(new Map<string, Promise<boolean>>());
  const change = useCallback((id: string, changes: Partial<CustomerPhoto>) => {
    setPhotos((all) => all.map((photo) => (photo.id === id ? { ...photo, ...changes } : photo)));
  }, []);

  const upload = useCallback(
    (name: CustomerPhotoName, read: () => Promise<Blob | null>, again = false) => {
      const run = async () => {
        const picture = await read();
        if (!picture) {
          change(name.id, { state: 'failed', ...photoFailure('photo_unreadable', again) });
          return false;
        }
        change(name.id, { picture });
        const answer = await storePhoto(token, name, picture);
        change(
          name.id,
          answer.success
            ? { state: 'stored', error: undefined, remedy: undefined }
            : { state: 'failed', ...photoFailure(answer.error, again) },
        );
        return answer.success;
      };
      running.current.set(
        name.id,
        run().finally(() => running.current.delete(name.id)),
      );
    },
    [change, storePhoto, token],
  );

  const retry = useCallback(
    ({ id, topic, slot, picture }: CustomerPhoto) => {
      if (!picture || running.current.has(id)) return;
      change(id, { state: 'uploading' });
      upload({ id, topic, slot }, async () => picture, true);
    },
    [change, upload],
  );
  useRetryWhenOnline(photos, retry);

  return {
    photoOf: (motif: Motif) => photos.find(showsMotif(motif)),
    /** A photo of the topic that did not arrive, which the customer may not have noticed while going on. */
    lostOf: (topic: PhotoTopic) => photos.find((photo) => photo.topic === topic && photo.state === 'failed'),
    retry,
    choose: (motif: Motif, file: File) => {
      const name = { ...motif, id: crypto.randomUUID() };
      setPhotos((all) => [
        ...all.filter((photo) => !showsMotif(motif)(photo)),
        { ...name, state: 'uploading' },
      ]);
      upload(name, () => shrinkPhoto(file));
    },
    remove: async (photo: CustomerPhoto) => {
      setPhotos((all) => all.filter(({ id }) => id !== photo.id));
      const answer = await removePhoto(token, photo.id);
      if (answer.success) return;
      const error = describePhotoRemovalFailure(answer.error);
      // Another photo may have taken its place meanwhile; storing that one removes this one too.
      setPhotos((all) => (all.some(showsMotif(photo)) ? all : [...all, { ...photo, error }]));
    },
    /** Waits for the uploads that still run. True when no photo of the topic is missing. */
    arrived: async (topic: PhotoTopic): Promise<boolean> => {
      const results = await Promise.all(
        photos
          .filter((photo) => photo.topic === topic)
          .map((photo) => running.current.get(photo.id) ?? photo.state === 'stored'),
      );
      return results.every(Boolean);
    },
  };
}

export type CustomerPhotos = ReturnType<typeof useCustomerPhotos>;

'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import type { CustomerActions, CustomerPhotoName } from '@/lib/photo-cases/customer-client';
import { PhotoWishes } from '@/lib/photo-cases/photo-wishes';

/** The photos of one case while the customer goes on, and the names of those that have not arrived. */
export function useCustomerPhotos(
  token: string,
  stored: readonly CustomerPhotoName[],
  interrupted: readonly CustomerPhotoName[],
  actions: Pick<CustomerActions, 'storePhoto' | 'removePhoto'>,
): { photos: PhotoWishes; unfinished: CustomerPhotoName[] } {
  const [photos] = useState(() => new PhotoWishes(token, stored, interrupted, actions));
  const wishes = useSyncExternalStore(photos.subscribe, photos.read, photos.read);
  useEffect(() => {
    window.addEventListener('online', photos.reconnect);
    return () => window.removeEventListener('online', photos.reconnect);
  }, [photos]);
  const unfinished = useMemo(
    () =>
      [...wishes.values()].flatMap(({ photo }) =>
        photo && photo.state !== 'stored' ? [{ id: photo.id, topic: photo.topic, slot: photo.slot }] : [],
      ),
    [wishes],
  );
  return { photos, unfinished };
}

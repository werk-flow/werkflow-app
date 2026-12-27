'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import type { CustomerActions, CustomerPhotoName } from '@/lib/photo-cases/customer-client';
import type { UnsettledPhoto } from '@/lib/photo-cases/customer-draft';
import { PhotoWishes, unsettledOf } from '@/lib/photo-cases/photo-wishes';

/** The photos of one case while the customer goes on, and what a reload must not forget about them. */
export function useCustomerPhotos(
  token: string,
  stored: readonly CustomerPhotoName[],
  interrupted: readonly UnsettledPhoto[],
  actions: Pick<CustomerActions, 'storePhoto' | 'removePhoto' | 'checkPhoto'>,
): { photos: PhotoWishes; unsettled: UnsettledPhoto[] } {
  const [photos] = useState(() => new PhotoWishes(token, stored, interrupted, actions));
  const wishes = useSyncExternalStore(photos.subscribe, photos.read, photos.read);
  useEffect(() => {
    window.addEventListener('online', photos.reconnect);
    return () => window.removeEventListener('online', photos.reconnect);
  }, [photos]);
  const unsettled = useMemo(() => unsettledOf(wishes), [wishes]);
  return { photos, unsettled };
}

'use client';

import { lazyDialog } from '@/components/shared/lazy-dialog';

// Its openers, the card popover and a drag onto the Parkplatz, load with every calendar, the office start included.
export const lazyParkingContextDialog = lazyDialog(() =>
  import('./parking-context-dialog').then((mod) => mod.ParkingContextDialog),
);

'use client';

import { lazyDialog } from '@/components/shared/lazy-dialog';

// Its openers, the card popover and a drag onto the Parkplatz, are part of the office start (`lab.office.cold-start`).
export const lazyParkingContextDialog = lazyDialog(() =>
  import('./parking-context-dialog').then((mod) => mod.ParkingContextDialog),
);

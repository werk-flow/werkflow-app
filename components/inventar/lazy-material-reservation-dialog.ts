import { lazyDialog } from '@/components/shared/lazy-dialog';

// Only Admin and Büro reserve (`lab.field.cold-start`).
export const lazyMaterialReservationDialog = lazyDialog(() =>
  import('./job-material-reservation-dialog').then((mod) => mod.JobMaterialReservationDialog),
);

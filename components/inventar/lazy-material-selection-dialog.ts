import { lazyDialog } from '@/components/shared/lazy-dialog';

export const lazyMaterialSelectionDialog = lazyDialog(() =>
  import('./job-material-selection-dialog').then((mod) => mod.MaterialSelectionDialog),
);

// A button can appear under the resting pointer when a job opens. Wait for movement over it.
export const materialSelectionIntent = {
  onPointerMove: lazyMaterialSelectionDialog.preload,
  onPointerDown: lazyMaterialSelectionDialog.preload,
  onFocus: lazyMaterialSelectionDialog.preload,
};

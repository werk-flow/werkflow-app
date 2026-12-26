// The button that opens „Zeit nachtragen“: the download of its form, which the spec can hold or fail, and
// the clock it refreshes after a save.
import type { ComponentType } from 'react';
import { lazyDialog as productLazyDialog, type LazyDialog } from '@/components/shared/lazy-dialog';

type ManualEntryButtonState = {
  /** Downloads of the form the button started. */
  downloads: number;
  /** The next downloads wait for `answer`; without it they arrive at once. */
  held: boolean;
  /** Answers the held download: the form, or a failed download. */
  answer: ((loaded: boolean) => void) | null;
  /** Reads of the clock after a save. */
  clockReads: number;
};

declare global {
  interface Window {
    uiContractManualEntryButton: ManualEntryButtonState;
  }
}

window.uiContractManualEntryButton = { downloads: 0, held: false, answer: null, clockReads: 0 };

async function download(): Promise<void> {
  const state = window.uiContractManualEntryButton;
  state.downloads += 1;
  if (!state.held) return;
  const loaded = await new Promise<boolean>((resolve) => {
    state.answer = resolve;
  });
  state.answer = null;
  if (!loaded) throw new Error('chunk download failed');
}

export function lazyDialog<P extends { open: boolean; onOpenChange: (open: boolean) => void }>(
  load: () => Promise<ComponentType<P>>,
): LazyDialog<P> {
  return productLazyDialog(() => download().then(load));
}

export function useClockState(): { refresh: () => Promise<void> } {
  return {
    refresh: async () => {
      window.uiContractManualEntryButton.clockReads += 1;
    },
  };
}

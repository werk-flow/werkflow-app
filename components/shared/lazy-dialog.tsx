'use client';

import { useEffect, useEffectEvent, type ComponentType, type ReactNode } from 'react';
import { DialogLoadingShell } from '@/components/shared/dialog-loading-shell';
import { useBanner } from '@/components/ui/banner';
import { FORM_LOAD_FAILED, moduleDownload } from '@/lib/ui/module-download';

type DialogOpenProps = { open: boolean; onOpenChange: (open: boolean) => void };

export type LazyDialog<P extends DialogOpenProps> = {
  /** Starts the download on the opener's intent (hover, focus, press, an opened menu). */
  preload: () => void;
  /** The download itself, for a step that needs the dialog to go on; a failed one rejects. */
  load: () => Promise<unknown>;
  /** Shows a shell while open until the module arrives, then keeps the dialog mounted. */
  Dialog: (props: P) => ReactNode;
  /** True while an open dialog waits for its download. */
  useWaiting: (open: boolean) => boolean;
  /** True once the module arrived, so an open dialog shows its form. */
  useLoaded: () => boolean;
};

// Only the latest open of any lazy dialog waits for its download: an open from another row,
// or of another dialog, closes the earlier one, so two dialogs never appear together.
let closeWaitingOpen: (() => void) | null = null;

/**
 * A dialog only some roles open, loaded on its opener's intent or on first open,
 * so a role that never opens it never downloads it (`lab.field.cold-start`).
 * A failed download closes the dialog with an error banner; the next open retries.
 */
export function lazyDialog<P extends DialogOpenProps>(load: () => Promise<ComponentType<P>>): LazyDialog<P> {
  const { start, preload, read, useDownload } = moduleDownload(load);

  function Dialog(props: P): ReactNode {
    const current = useDownload();
    const { showBanner } = useBanner();
    const { open, onOpenChange } = props;
    // Only opening runs the effect. A caller's new `onOpenChange` on a later render must not:
    // it would close a dialog that opened from this one and still waits for its download.
    const closeOpen = useEffectEvent(() => onOpenChange(false));
    const reportFailure = useEffectEvent(() => showBanner({ variant: 'error', message: FORM_LOAD_FAILED }));

    useEffect(() => {
      if (!open) return;
      // Every open ends an earlier one still waiting, also when this dialog is already loaded.
      closeWaitingOpen?.();
      if (read().status === 'loaded') return;
      let waiting = true;
      const close = (): void => {
        waiting = false;
        closeOpen();
      };
      closeWaitingOpen = close;
      start().then(
        () => {
          if (closeWaitingOpen === close) closeWaitingOpen = null;
        },
        () => {
          if (closeWaitingOpen === close) closeWaitingOpen = null;
          if (!waiting) return;
          closeOpen();
          reportFailure();
        },
      );
      return () => {
        waiting = false;
        if (closeWaitingOpen === close) closeWaitingOpen = null;
      };
    }, [open]);

    if (current.status !== 'loaded')
      return open ? <DialogLoadingShell open={open} onOpenChange={onOpenChange} /> : null;
    const Loaded = current.module;
    return <Loaded {...props} />;
  }

  function useWaiting(open: boolean): boolean {
    const current = useDownload();
    return open && current.status === 'loading';
  }

  function useLoaded(): boolean {
    return useDownload().status === 'loaded';
  }

  return {
    useLoaded,
    preload,
    load: start,
    Dialog,
    useWaiting,
  };
}

'use client';

import { useEffect, useEffectEvent, useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import { DialogLoadingShell } from '@/components/shared/dialog-loading-shell';
import { useBanner } from '@/components/ui/banner';

type DialogOpenProps = { open: boolean; onOpenChange: (open: boolean) => void };

type LoadState<P> = { status: 'idle' | 'loading' } | { status: 'loaded'; component: ComponentType<P> };

const IDLE = { status: 'idle' } as const;

const LOAD_FAILED_MESSAGE =
  'Das Formular konnte nicht geladen werden. Prüfe deine Verbindung und versuche es erneut.';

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

type ModuleDownload<P> = {
  /** Starts the download once; a failed one starts again on the next call. */
  start: () => Promise<ComponentType<P>>;
  subscribe: (listener: () => void) => () => void;
  read: () => LoadState<P>;
};

function moduleDownload<P>(load: () => Promise<ComponentType<P>>): ModuleDownload<P> {
  let state: LoadState<P> = IDLE;
  let download: Promise<ComponentType<P>> | null = null;
  const listeners = new Set<() => void>();

  function update(next: LoadState<P>): void {
    state = next;
    for (const listener of listeners) listener();
  }

  return {
    start: () => {
      if (download) return download;
      update({ status: 'loading' });
      download = load().then(
        (component) => {
          update({ status: 'loaded', component });
          return component;
        },
        (error: unknown) => {
          download = null;
          update(IDLE);
          throw error;
        },
      );
      return download;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read: () => state,
  };
}

/**
 * A dialog only some roles open, loaded on its opener's intent or on first open,
 * so a role that never opens it never downloads it (`lab.field.cold-start`).
 * A failed download closes the dialog with an error banner; the next open retries.
 */
export function lazyDialog<P extends DialogOpenProps>(load: () => Promise<ComponentType<P>>): LazyDialog<P> {
  const { start, subscribe, read } = moduleDownload(load);

  // The server and the hydrating client never hold the module: a closed dialog renders nothing.
  function useLoadState(): LoadState<P> {
    return useSyncExternalStore(subscribe, read, () => IDLE);
  }

  function Dialog(props: P): ReactNode {
    const current = useLoadState();
    const { showBanner } = useBanner();
    const { open, onOpenChange } = props;
    // Only opening runs the effect. A caller's new `onOpenChange` on a later render must not:
    // it would close a dialog that opened from this one and still waits for its download.
    const closeOpen = useEffectEvent(() => onOpenChange(false));
    const reportFailure = useEffectEvent(() =>
      showBanner({ variant: 'error', message: LOAD_FAILED_MESSAGE }),
    );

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
    const Loaded = current.component;
    return <Loaded {...props} />;
  }

  function useWaiting(open: boolean): boolean {
    const current = useLoadState();
    return open && current.status === 'loading';
  }

  function useLoaded(): boolean {
    return useLoadState().status === 'loaded';
  }

  return {
    useLoaded,
    preload: () => {
      // eslint-disable-next-line no-restricted-syntax -- an intent download that fails costs nothing yet: the open that needs the dialog retries it and reports the failure
      start().catch(() => undefined);
    },
    load: start,
    Dialog,
    useWaiting,
  };
}

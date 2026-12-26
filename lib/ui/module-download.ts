import { useSyncExternalStore } from 'react';

type DownloadState<M> = { status: 'idle' | 'loading' | 'failed' } | { status: 'loaded'; module: M };

const IDLE = { status: 'idle' } as const;

/** What a surface says when the form it opens on demand did not arrive. */
export const FORM_LOAD_FAILED =
  'Das Formular konnte nicht geladen werden. Prüfe deine Verbindung und versuche es erneut.';

type ModuleDownload<M> = {
  /** Starts the download once; a failed one starts again on the next call. */
  start: () => Promise<M>;
  /** Starts it on the opener's intent: hover, focus, press or an opened menu. */
  preload: () => void;
  read: () => DownloadState<M>;
  useDownload: () => DownloadState<M>;
};

/** Code a page downloads only when someone is about to use it, once for every place that shows it. */
export function moduleDownload<M>(load: () => Promise<M>): ModuleDownload<M> {
  let state: DownloadState<M> = IDLE;
  let download: Promise<M> | null = null;
  const listeners = new Set<() => void>();

  function update(next: DownloadState<M>): void {
    state = next;
    for (const listener of listeners) listener();
  }

  function start(): Promise<M> {
    if (download) return download;
    update({ status: 'loading' });
    download = load().then(
      (module) => {
        update({ status: 'loaded', module });
        return module;
      },
      (error: unknown) => {
        download = null;
        update({ status: 'failed' });
        throw error;
      },
    );
    return download;
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  const read = (): DownloadState<M> => state;

  return {
    start,
    preload: () => {
      // eslint-disable-next-line no-restricted-syntax -- an intent download that fails costs nothing yet: the open that needs the module retries it and reports the failure
      start().catch(() => undefined);
    },
    read,
    // The server and the hydrating client never hold the module.
    useDownload: () => useSyncExternalStore(subscribe, read, () => IDLE),
  };
}

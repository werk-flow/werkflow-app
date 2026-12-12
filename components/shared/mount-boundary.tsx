'use client';

import {
  createContext,
  Suspense as ReactSuspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactElement,
  type ReactNode,
  type SuspenseProps,
} from 'react';

type MountSource = 'server' | 'code' | 'route';
const Source = createContext<MountSource | null>(null);
// Only browser effects mutate this registry; server renders publish no shared request state.
const pending = new Set<symbol>();
const publish = (): void => {
  if (pending.size)
    document.documentElement.setAttribute('data-mount-fallback-pending', String(pending.size));
  else document.documentElement.removeAttribute('data-mount-fallback-pending');
};

/** A fallback adds no DOM wrapper or siblings, so structural CSS selectors keep their meaning. */
export function MountFallback({
  source,
  children,
}: {
  source: MountSource;
  children?: ReactNode;
}): ReactElement {
  const [holder] = useState(() => Symbol('mount fallback'));
  useLayoutEffect(() => {
    pending.add(holder);
    publish();
  }, [holder]);
  // Passive unmount and mount effects flush together. Replacement views register their reads
  // before the browser observer can see the released fallback's count and drain another read.
  useEffect(
    () => () => {
      pending.delete(holder);
      publish();
    },
    [holder],
  );
  return <Source value={source}>{children}</Source>;
}

/** Provenance is written only on an element the fallback itself renders. */
export function useFallbackSource(): MountSource | null {
  return useContext(Source);
}

/** The client wrapper preserves React's streaming boundary and registers its pending fallback. */
export function Suspense({
  source = 'server',
  fallback,
  ...props
}: SuspenseProps & { source?: 'server' | 'code' }): ReactElement {
  return <ReactSuspense {...props} fallback={<MountFallback source={source}>{fallback}</MountFallback>} />;
}

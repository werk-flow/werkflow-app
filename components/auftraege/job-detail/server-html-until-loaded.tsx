'use client';

import { startTransition, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { useHydratedFromServer } from '@/hooks/use-hydrated';

/**
 * Shows the server's finished page until the code of `children`, a download of its own, has arrived.
 *
 * React cannot hydrate a page whose code is missing, and any change around such a page (the live
 * connection, the clock) makes it drop the finished page for the route's loading view. So the
 * hydrating client takes over the wrapper alone: React never patches text that is marked as allowed
 * to differ, so the HTML inside stays. Once the code is there, the live page replaces it in one
 * step. A page opened inside the app has no server HTML and renders at once.
 */
export function ServerHtmlUntilLoaded({
  load,
  children,
}: {
  load: () => Promise<unknown>;
  children: ReactNode;
}) {
  const fromServer = useHydratedFromServer();
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!fromServer) return;
    const show = () => {
      startTransition(() => {
        setLoaded(true);
      });
    };
    // After a failure the page renders too: it downloads again and reports what it cannot load.
    load().then(show, show);
  }, [fromServer, load]);

  if (!fromServer || loaded) return children;
  if (typeof window === 'undefined') return <div className="contents">{children}</div>;
  return (
    <div className="contents" suppressHydrationWarning>
      {''}
    </div>
  );
}

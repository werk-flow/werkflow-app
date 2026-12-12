import { use, useEffect, useLayoutEffect, useState } from 'react';
import { Suspense } from '@/components/shared/mount-boundary';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';

declare global {
  interface Window {
    uiMountScene: {
      server: () => void;
      code: () => void;
      registered: string[];
      laterSawFirstReady: boolean;
    };
  }
}

function MountedRegion({ gate, name }: { gate: Promise<void>; name: 'earlier' | 'later' }) {
  use(gate);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    window.uiMountScene.registered.push(name);
    void fetch(`/api/mount-${name}`)
      .then((response) => response.text())
      .then(() => {
        if (name === 'later')
          window.uiMountScene.laterSawFirstReady =
            document.querySelector('[data-mount-fixture]')?.getAttribute('data-first-view-ready') === 'true';
        setReady(true);
      });
  }, [name]);
  useLayoutEffect(() => {
    if (name === 'earlier' && ready)
      document.querySelector('[data-mount-fixture]')?.setAttribute('data-first-view-ready', 'true');
  }, [name, ready]);
  return (
    <article style={{ height: 100, width: 100 }}>
      {ready ? 'Bereit' : <Skeleton className="h-5 w-20" />}
    </article>
  );
}

/** Real null and visible fallbacks; each resolved child registers its own HTTP read in a passive effect. */
export function SkeletonMountFixture() {
  const [show, setShow] = useState(false);
  const [server] = useState(() => Promise.withResolvers<void>());
  const [code] = useState(() => Promise.withResolvers<void>());
  useEffect(() => {
    window.uiMountScene = {
      server: () => server.resolve(),
      code: () => code.resolve(),
      registered: [],
      laterSawFirstReady: false,
    };
  }, [server, code]);
  return (
    <main data-mount-fixture>
      <h1>Komponentenverträge</h1>
      <Button onClick={() => setShow(true)}>Bereiche laden</Button>
      <section
        aria-label="Ohne Beobachtung"
        className="space-y-6"
        style={{ display: 'flex', flexDirection: 'column', width: 100 }}
      >
        <article style={{ height: 100, width: 100 }} />
      </section>
      <section aria-label="Serverbereich">
        {show ? (
          <Suspense fallback={null}>
            <MountedRegion gate={server.promise} name="earlier" />
          </Suspense>
        ) : null}
      </section>
      <section
        aria-label="Mit Beobachtung"
        className="space-y-6"
        style={{ display: 'flex', flexDirection: 'column', width: 100 }}
      >
        {show ? (
          <Suspense source="code" fallback={<Skeleton style={{ height: 100, width: 100 }} />}>
            <MountedRegion gate={code.promise} name="later" />
          </Suspense>
        ) : null}
      </section>
    </main>
  );
}

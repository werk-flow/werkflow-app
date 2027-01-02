import { useEffect, useState } from 'react';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { mountFixture } from '../mount-fixture';
import { ROUTE_REFRESH_EVENT } from '../route-refresh-event';

const back = { label: 'Kunden', href: '/kunden' };
const main = [{ id: 'details', title: 'Details', state: { kind: 'loading' } }] as const;
const ready = { kind: 'ready', title: 'Familie Sommer', main } as const;
const loading = { kind: 'loading', main } as const;

/** A record whose name comes with it, one whose path ends at the area, and one that failed. */
function RecordPathFixture() {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const load = () => setLoaded(true);
    window.addEventListener(ROUTE_REFRESH_EVENT, load);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, load);
  }, []);
  return (
    <>
      <p role="heading" aria-level={1}>
        Komponentenverträge
      </p>
      <section aria-label="Name folgt">
        {loaded ? (
          <RecordPageFrame variant="standard" back={back} number="Familie Sommer" state={ready} />
        ) : (
          <RecordPageFrame variant="standard" back={back} number={null} state={loading} />
        )}
      </section>
      <section aria-label="Ohne Namen">
        <RecordPageFrame
          variant="standard"
          back={back}
          fallback="Kunde"
          state={loaded ? ready : { ...loading, unnumbered: true }}
        />
      </section>
      <section aria-label="Nicht geladen">
        <RecordPageFrame
          variant="standard"
          back={back}
          fallback="Kunde"
          state={{ kind: 'failed', message: 'Der Kunde wurde nicht geladen.' }}
        />
      </section>
    </>
  );
}

mountFixture(<RecordPathFixture />);

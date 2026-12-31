import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SectionError } from '@/components/ui/section-error';
import { useLiveView, type LiveViewResult } from '@/hooks/use-live-view';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { OpenDialogProvider, RegisterOpenDialog } from '@/components/ui/open-dialog-context';
import { mountFixture } from '../mount-fixture';

function LiveViewEnableFixture(): React.JSX.Element {
  const [enabled, setEnabled] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [search, setSearch] = useState('a');
  const [aborted, setAborted] = useState(0);
  const [requests, setRequests] = useState<
    Array<{ signal: AbortSignal; search: string; complete: () => void; fail: () => void }>
  >([]);
  const view = useLiveView<number>({
    // The contract emits job events through the fake channel (calendar-service-boundaries.tsx).
    tables: ['jobs'],
    enabled,
    read: ({ signal }) =>
      new Promise<LiveViewResult<number>>((resolve) => {
        signal.addEventListener('abort', () => setAborted((count) => count + 1), { once: true });
        setRequests((previous) => [
          ...previous,
          {
            signal,
            // The search of the render whose reader runs, as the job picker reads its request.
            search,
            complete: () => resolve({ ok: true, data: previous.length + 1 }),
            fail: () => resolve({ ok: false, error: 'Lesen fehlgeschlagen' }),
          },
        ]);
      }),
    readKey: search,
  });
  // A changed search reads at once, as the job picker does.
  const { refresh, replace } = view;
  const readSearch = useRef(search);
  useEffect(() => {
    if (readSearch.current === search) return;
    readSearch.current = search;
    void refresh();
  }, [search, refresh]);
  // The read in flight answers, or a retry runs, in the commit of a new search, before its passive effects run.
  const answerOnSearchRef = useRef<(() => void) | null>(null);
  const replaceOnSearchRef = useRef(false);
  useLayoutEffect(() => {
    if (answerOnSearchRef.current) {
      answerOnSearchRef.current();
    }
    answerOnSearchRef.current = null;
    if (replaceOnSearchRef.current) void replace();
    replaceOnSearchRef.current = false;
  }, [search, replace]);
  return (
    <section aria-label="Leseaktivierung">
      <button type="button" onClick={() => setEnabled((previous) => !previous)}>
        {enabled ? 'Lesen deaktivieren' : 'Lesen aktivieren'}
      </button>
      <button type="button" onClick={() => void view.refresh()}>
        Erneut lesen
      </button>
      <button type="button" onClick={() => setSearch((previous) => (previous === 'a' ? 'b' : 'a'))}>
        Suche ändern
      </button>
      <button
        type="button"
        onClick={() => {
          answerOnSearchRef.current = requests.at(-1)?.complete ?? null;
          // After the click's dispatch, so React renders at default priority and runs passive effects in a later task.
          setTimeout(() => setSearch((previous) => (previous === 'a' ? 'b' : 'a')), 0);
        }}
      >
        Suche ändern, während das Lesen antwortet
      </button>
      <button
        type="button"
        onClick={() => {
          replaceOnSearchRef.current = true;
          setSearch((previous) => (previous === 'a' ? 'b' : 'a'));
        }}
      >
        Suche ändern und sofort erneut laden
      </button>
      <button type="button" onClick={() => setDialogOpen((previous) => !previous)}>
        {dialogOpen ? 'Dialog schließen' : 'Dialog öffnen'}
      </button>
      {dialogOpen && <RegisterOpenDialog />}
      <output aria-label="Lesevorgänge">{requests.length}</output>
      <output aria-label="Lesezustand">{view.isRefreshing ? 'Lädt' : 'Ruhend'}</output>
      <output aria-label="Abgebrochene Lesevorgänge">{aborted}</output>
      <output aria-label="Leseergebnis">{view.data ?? 'Unbekannt'}</output>
      <output aria-label="Lesestatus">{view.isStale ? 'Veraltet' : 'Aktuell'}</output>
      {/* A first read that failed: the region's retry, as the live sections render it. */}
      {view.data === undefined && view.error !== null && (
        <SectionError title={view.error} onRetry={view.replace} />
      )}
      {requests.map((request, index) => (
        <div key={index}>
          <output aria-label={`Lesesignal ${index + 1}`}>
            {request.signal.aborted ? 'Abgebrochen' : 'Aktiv'}
          </output>
          <output aria-label={`Lesesuche ${index + 1}`}>{request.search}</output>
          <button type="button" onClick={request.complete}>
            Lesen {index + 1} abschließen
          </button>
          <button type="button" onClick={request.fail}>
            Lesen {index + 1} fehlschlagen
          </button>
        </div>
      ))}
    </section>
  );
}

mountFixture(
  <main>
    <h1>Komponentenverträge</h1>
    <OpenDialogProvider>
      <RealtimeProvider>
        <LiveViewEnableFixture />
      </RealtimeProvider>
    </OpenDialogProvider>
  </main>,
);

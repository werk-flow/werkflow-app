import { createRoot } from 'react-dom/client';
import { callServer } from 'next/dist/client/app-call-server';
import {
  createMutableActionQueue,
  publicAppRouterInstance,
} from 'next/dist/client/components/app-router-instance';
import { restore } from 'next/dist/client/components/navigator';
import { createInitialRouterState } from 'next/dist/client/components/router-reducer/create-initial-router-state';
import { useActionQueue } from 'next/dist/client/components/use-action-queue';

// Run Next's real queue and reducers. Deliver the route and the action's result in separate chunks.
const data = { r: 'Auftrag', p: false, v: null };
const queue = createMutableActionQueue(
  createInitialRouterState({
    navigatedAt: 0,
    location: null,
    initialRSCPayloadChunks: null,
    initialRSCPayload: {
      c: ['', 'auftrag'],
      q: '',
      i: false,
      S: false,
      m: undefined,
      G: [() => null, null],
      t: { t: { s: '', d: data, c: new Map([['children', { s: '__PAGE__', d: data }]]) }, h: data },
    },
  }),
);
const stream = new TransformStream<Uint8Array, Uint8Array>();
const writer = stream.writable.getWriter();
const send = (chunk: string) => writer.write(new TextEncoder().encode(chunk + '\n'));
const reduce = queue.action;
queue.action = (state, action) => {
  if (action.type === 'refresh') document.title += ' refresh';
  return reduce(state, action);
};
const routerFetch = async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
  if (init?.method !== 'POST') {
    document.title += ' GET ' + new URL(input instanceof Request ? input.url : input, location.href).pathname;
    return new Promise<Response>(() => undefined);
  }
  document.title += 'POST';
  return new Response(stream.readable, {
    headers: { 'Content-Type': 'text/x-component', 'x-action-revalidated': '1' },
  });
};
window.fetch = Object.assign(routerFetch, { preconnect: window.fetch.preconnect });
const save = () => {
  void callServer('00', []).then(() => {
    document.title += ' Ergebnis';
  });
  publicAppRouterInstance.refresh();
};
const route = { t: { s: '', d: data, c: '$Q2' }, h: data };
const children = JSON.stringify([['children', { s: '__PAGE__', d: data }]]);
const root = JSON.stringify({ a: '$@1', i: false, q: '', t: route });
function Router() {
  useActionQueue(queue);
  return (
    <>
      <button onClick={save}>Speichern</button>
      <button onClick={() => send(`2:${children}\n0:${root}`)}>Seite</button>
      <button onClick={() => send('1:{"success":true}')}>Ergebnis</button>
      <button onClick={() => restore(new URL('/zurueck', location.origin), undefined)}>Zurück</button>
    </>
  );
}
createRoot(document.body).render(<Router />);

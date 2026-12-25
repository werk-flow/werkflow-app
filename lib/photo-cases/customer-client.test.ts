import { afterEach, expect, test } from 'bun:test';
import { customerActions } from './customer-client';

// The three steps of one photo from the page's side: a break at any of them is a failure the page can repeat, and a
// repeat sends no picture that had already arrived.

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const PHOTO = { id: '12773000-0000-4000-8000-000000000001', topic: 'bad', slot: 'raum' } as const;
const UPLOAD = 'https://storage.example.test/staging?signature=x';
const picture = new Blob(['picture'], { type: 'image/jpeg' });

/** Answers each call in turn; an answer that is missing is a lost connection. */
async function storeWith(...answers: (Response | null)[]) {
  const calls: string[] = [];
  globalThis.fetch = Object.assign(
    async (input: string | URL | Request) => {
      calls.push(String(input));
      const answer = answers[calls.length - 1];
      if (!answer) throw new TypeError('Failed to fetch');
      return answer;
    },
    { preconnect: realFetch.preconnect },
  );
  return { result: await customerActions.storePhoto('token', PHOTO, picture), calls };
}
const ticket = (uploadUrl: string | null) => Response.json({ uploadUrl });

test('a photo goes to the storage between its two calls', async () => {
  const { result, calls } = await storeWith(ticket(UPLOAD), new Response(), Response.json({ stored: true }));
  expect(result).toEqual({ success: true });
  expect(calls).toEqual(['/api/fotos/foto-ticket', UPLOAD, '/api/fotos/foto-fertig']);
});

test('a photo stored while its answer was lost counts as stored on the next try, and is not sent again', async () => {
  const first = await storeWith(ticket(UPLOAD), new Response(), null);
  expect(first.result).toEqual({ success: false, error: 'unavailable' });
  expect(first.calls.at(-1)).toBe('/api/fotos/foto-fertig');
  // The repeat starts at the ticket, which finds the photo; a second finish would find no upload.
  expect(await storeWith(ticket(null))).toEqual({
    result: { success: true },
    calls: ['/api/fotos/foto-ticket'],
  });
});

test('a break at any step can be repeated, and a refusal keeps its reason', async () => {
  const lost = { success: false, error: 'unavailable' } as const;
  expect((await storeWith()).result).toEqual(lost);
  expect((await storeWith(ticket(UPLOAD))).result).toEqual(lost);
  expect((await storeWith(ticket(UPLOAD), new Response(null, { status: 403 }))).result).toEqual(lost);
  expect((await storeWith(ticket(UPLOAD), new Response())).result).toEqual(lost);
  const refusal = Response.json({ error: 'photo_refused' }, { status: 422 });
  expect((await storeWith(ticket(UPLOAD), new Response(), refusal)).result).toEqual({
    success: false,
    error: 'photo_refused',
  });
});

test('a ticket or a finish that stalls ends as a failure, so „Absenden“ never waits for ever', async () => {
  const limits: number[] = [];
  const realTimeout = AbortSignal.timeout;
  AbortSignal.timeout = (milliseconds) => {
    limits.push(milliseconds);
    return realTimeout.call(AbortSignal, milliseconds);
  };
  try {
    await storeWith(ticket(UPLOAD), new Response(), Response.json({ stored: true }));
  } finally {
    AbortSignal.timeout = realTimeout;
  }
  expect(limits).toEqual([30_000, 90_000, 30_000]);
});

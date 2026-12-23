import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { FORBIDDEN, UNAVAILABLE, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { FIELD_SYNC_TODAY_PATH, fieldSyncTodaySchema } from '@werkflow/contracts/today';
import { z } from '@werkflow/contracts/zod';

// The server of the device flows: Supabase Auth's sign-in, refresh and sign-out, and field sync's day
// read, as far as the app asks them. Only the `test` app knows it (src/variant.ts). It holds made-up
// people, one for each answer a flow needs, and keeps their sessions in memory.
// Usage: bun apps/mobile/e2e/stand-in.ts

export const STAND_IN_PORT = 4698;
/** The other origin a redirect points at. It counts what reaches it: a token must not. */
export const ELSEWHERE_PORT = 4699;
export const PASSWORD = 'Richtig-2026';

/**
 * What the day read answers a person; `asked` counts the reads of this session, from 1. `connected`
 * turns true when the flow asks for it: a phone repeats a read whose connection breaks by itself.
 */
type Day = (session: {
  asked: number;
  renewed: boolean;
  connected: boolean;
}) => 'day' | 'cut' | 'redirect' | Refusal;
type Refusal = { status: number; verdict: FieldSyncVerdict };

const UNAUTHENTICATED: Refusal = { status: 401, verdict: { outcome: 'retry', code: 'unauthenticated' } };

const DAYS: Record<string, Day> = {
  /** Everything works. */
  monteur: () => 'day',
  /** The first token counts as ended, the renewed one works. */
  abgelaufen: ({ renewed }) => (renewed ? 'day' : UNAUTHENTICATED),
  /** Auth ended the session: no token works, and the refresh is refused. */
  beendet: () => UNAUTHENTICATED,
  /** No member of an organization any more. */
  gesperrt: () => ({ status: 403, verdict: FORBIDDEN }),
  /** The server fails once. */
  stoerung: ({ asked }) => (asked === 1 ? { status: 503, verdict: UNAVAILABLE } : 'day'),
  /** Every connection breaks after the sign-in, until the flow ends that. */
  funkloch: ({ connected }) => (connected ? 'day' : 'cut'),
  /** Something in front of the server sends the app elsewhere, once. */
  umleitung: ({ asked }) => (asked === 1 ? 'redirect' : 'day'),
};
/** This person's sign-in reaches no server. */
const OFFLINE = 'offline';

const userIdOf = (name: string): string =>
  `a0000000-0000-4000-8000-${String(Object.keys(DAYS).indexOf(name) + 1).padStart(12, '0')}`;
const nameOf = (email: string): string => email.split('@')[0] ?? '';

/** A customer of the day the phone stores. e2e/stored-file.ts looks for the name in the phone's files. */
export const STORED_CUSTOMER = 'Familie Musterhuber-Beispiel';
/** Two jobs with three visits. */
const FUNKLOCH_JOBS = [
  { title: 'Heizung warten', hours: [7, 13] },
  { title: 'Waschbecken tauschen', hours: [10] },
].map(({ title, hours }, index) => ({
  jobId: `c0000000-0000-4000-8000-00000000000${index + 1}`,
  jobNumber: `AUF-2026-${index + 1}`,
  title,
  requestedOutcome: null,
  plannedWorkingMinutes: 60,
  visits: hours.map((hour) => ({
    startAt: new Date(Date.UTC(2026, 11, 23, hour)).toISOString(),
    endAt: new Date(Date.UTC(2026, 11, 23, hour + 1)).toISOString(),
  })),
  customerName: STORED_CUSTOMER,
  customerPhone: null,
  siteName: null,
  siteAddress: null,
  accessNotes: null,
  contactName: null,
  contactRole: null,
  contactPhone: null,
  project: null,
  instructions: [],
}));

// A changed contract stops the stand-in here, not a flow later.
const dayOf = (name: string) =>
  fieldSyncTodaySchema.parse({
    version: '1',
    berlinDate: new Date().toISOString().slice(0, 10),
    // Not midnight: a day must not end while a flow shows it.
    validUntil: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
    userId: userIdOf(name),
    organizationId: '10000000-0000-4000-8000-000000000001',
    assignments: name === 'funkloch' ? FUNKLOCH_JOBS : [],
  });

const signInSchema = z.object({ email: z.string(), password: z.string() });
const refreshSchema = z.object({ refresh_token: z.string() });

type SignedIn = { name: string; asked: number; tokens: number };

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  let text = '';
  for await (const chunk of request) text += String(chunk);
  return JSON.parse(text);
}

/** Starts both origins. `close` ends them. */
export async function startStandIn(port = STAND_IN_PORT, elsewherePort = ELSEWHERE_PORT) {
  const sessions = new Map<string, SignedIn>();
  /** What the redirect did: how often it was sent, and how many requests followed it. */
  const redirects = { sent: 0, followed: 0 };
  let connected = false;

  function json(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  }
  /** A token names its session and counts up with each refresh: `<session>.<count>`. */
  function grant(response: ServerResponse, id: string, session: SignedIn): void {
    session.tokens += 1;
    json(response, 200, {
      access_token: `${id}.${session.tokens}`,
      refresh_token: id,
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: userIdOf(session.name), email: `${session.name}@example.com` },
    });
  }
  async function signIn(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { email, password } = signInSchema.parse(await bodyOf(request));
    const name = nameOf(email);
    if (name === OFFLINE) return void request.socket.destroy();
    if (!Object.hasOwn(DAYS, name) || password !== PASSWORD)
      return json(response, 400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    const id = crypto.randomUUID();
    const session = { name, asked: 0, tokens: 0 };
    sessions.set(id, session);
    grant(response, id, session);
  }
  async function refresh(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { refresh_token: id } = refreshSchema.parse(await bodyOf(request));
    const session = sessions.get(id);
    if (!session || session.name === 'beendet')
      return json(response, 400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
    grant(response, id, session);
  }
  function today(request: IncomingMessage, response: ServerResponse): void {
    const [id = '', count] = (request.headers.authorization ?? '').replace('Bearer ', '').split('.');
    const session = sessions.get(id);
    const day = session && DAYS[session.name];
    if (!day) return json(response, 401, UNAUTHENTICATED.verdict);
    session.asked += 1;
    const answer = day({ asked: session.asked, renewed: Number(count) > 1, connected });
    if (answer === 'day') return json(response, 200, dayOf(session.name));
    if (answer === 'cut') return void request.socket.destroy();
    if (answer !== 'redirect') return json(response, answer.status, answer.verdict);
    redirects.sent += 1;
    response.writeHead(302, { Location: `http://localhost:${elsewherePort}/` }).end();
  }

  const standIn = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://localhost');
    const answered = async (): Promise<void> => {
      if (pathname === FIELD_SYNC_TODAY_PATH) return today(request, response);
      if (pathname === '/auth/v1/logout') return void response.writeHead(204).end();
      if (pathname === '/stand-in/redirects') return json(response, 200, redirects);
      if (pathname === '/stand-in/network') {
        connected = searchParams.get('connected') === 'true';
        return json(response, 200, {});
      }
      if (pathname !== '/auth/v1/token') return json(response, 404, {});
      return searchParams.get('grant_type') === 'password'
        ? signIn(request, response)
        : refresh(request, response);
    };
    answered().catch((error: unknown) => {
      console.error(`[stand-in] ${request.method} ${pathname}`, error);
      json(response, 500, {});
    });
  });
  const elsewhere = createServer((_, response) => {
    redirects.followed += 1;
    response.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>Elsewhere</p>');
  });

  const listening = (server: Server, on: number): Promise<void> =>
    new Promise((resolve, reject) => {
      server.once('error', reject).listen(on, () => resolve());
    });
  await Promise.all([listening(standIn, port), listening(elsewhere, elsewherePort)]);
  return {
    redirects,
    close(): void {
      for (const server of [standIn, elsewhere]) {
        server.close();
        server.closeAllConnections();
      }
    },
  };
}

if (import.meta.main) {
  await startStandIn();
  console.info(`[stand-in] ready on ${STAND_IN_PORT}`);
  // To e2e/run.ts, which waits for it.
  process.send?.('ready');
}

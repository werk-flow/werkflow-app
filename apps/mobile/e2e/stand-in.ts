import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { APP_HEADERS } from '@werkflow/contracts/app-headers';
import { FIELD_SYNC_ME_PATH, fieldSyncMeSchema } from '@werkflow/contracts/me';
import { FIELD_SYNC_OPERATIONS_PATH } from '@werkflow/contracts/operations';
import { FORBIDDEN, UNAVAILABLE, UPDATE_REQUIRED, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { FIELD_SYNC_TODAY_PATH, fieldSyncTodaySchema } from '@werkflow/contracts/today';
import { z } from '@werkflow/contracts/zod';
import { createStandInClock } from './stand-in-clock';
import { createStandInDictation } from './stand-in-dictation';
import { createStandInCorrections, OWN_TIME_PATH, standInOwnTime } from './stand-in-own-time';
import {
  createStandInMaterial,
  isMaterialBooking,
  MATERIAL_RECENT_PATH,
  MATERIAL_SEARCH_PATH,
} from './stand-in-material';
import { createStandInOutcomes } from './stand-in-outcomes';
import { documentsOf, packOf } from './stand-in-packs';
import { createStandInReports } from './stand-in-reports';

// The server of the device flows: Supabase Auth's sign-in, refresh and sign-out, and field sync's reads
// of the person, their day and their clock, and its record of their time, their photos, their Arbeitsnachweise,
// their material and of how their visits ended, as far as the app asks them. Only the `test` app knows it
// (src/variant.ts). It holds made-up people, one for each answer a flow needs, and keeps their sessions in memory.
// Usage: bun apps/mobile/e2e/stand-in.ts

/** The contract brings it (werk-flow/werkflow-planning#1204). */
const FIELD_SYNC_CLOCK_PATH = '/api/field-sync/v1/clock';

export const STAND_IN_PORT = 4698;
/** The other origin a redirect points at. It counts what reaches it: a token must not. */
export const ELSEWHERE_PORT = 4699;
export const PASSWORD = 'Richtig-2026';

/**
 * What each address answers; `asked` counts this session's reads of the person, from 1. `connected`
 * turns true when the flow asks for it: a phone repeats a read whose connection breaks by itself.
 */
type Answers = (session: {
  asked: number;
  renewed: boolean;
  connected: boolean;
}) => 'person' | 'cut' | 'redirect' | Refusal;
type Refusal = { status: number; verdict: FieldSyncVerdict };

const UNAUTHENTICATED: Refusal = { status: 401, verdict: { outcome: 'retry', code: 'unauthenticated' } };

const HAS_OWN_TIME = 'zeiten';
const ANSWERS: Record<string, Answers> = {
  /** Everything works. */
  monteur: () => 'person',
  /** The first token counts as ended, the renewed one works. */
  abgelaufen: ({ renewed }) => (renewed ? 'person' : UNAUTHENTICATED),
  /** Auth ended the session: no token works, and the refresh is refused. */
  beendet: () => UNAUTHENTICATED,
  /** No member of an organization any more. */
  gesperrt: () => ({ status: 403, verdict: FORBIDDEN }),
  /** The server fails once. */
  stoerung: ({ asked }) => (asked === 1 ? { status: 503, verdict: UNAVAILABLE } : 'person'),
  /** Every connection breaks after the sign-in, until the flow ends that. */
  funkloch: ({ connected }) => (connected ? 'person' : 'cut'),
  /** Is in both organizations. Without signal while the flow says so. */
  zweibetriebe: ({ connected }) => (connected ? 'person' : 'cut'),
  /** Something in front of the server sends the app elsewhere, once. */
  umleitung: ({ asked }) => (asked === 1 ? 'redirect' : 'person'),
  /** Has recorded time and a Zeitkonto. Everybody else has none. Without signal while the flow says so. */
  [HAS_OWN_TIME]: ({ connected }) => (connected ? 'person' : 'cut'),
};
/** This person's sign-in reaches no server. */
const OFFLINE = 'offline';

const userIdOf = (name: string): string =>
  `a0000000-0000-4000-8000-${String(Object.keys(ANSWERS).indexOf(name) + 1).padStart(12, '0')}`;
const nameOf = (email: string): string => email.split('@')[0] ?? '';

const HAUSTECHNIK = '10000000-0000-4000-8000-000000000001';
const BAEDER = '20000000-0000-4000-8000-000000000002';
/** Who has jobs today, and in which organization. Everybody else has none. */
const JOBS_OF: Record<string, string> = {
  funkloch: HAUSTECHNIK,
  zweibetriebe: HAUSTECHNIK,
  [HAS_OWN_TIME]: HAUSTECHNIK,
};

/** A customer of the day the phone stores. e2e/stored-file.ts looks for the name in the phone's files. */
export const STORED_CUSTOMER = 'Familie Musterhuber-Beispiel';
/** Two jobs with three visits. Only the first has an address and a number, so only it leads to the maps and the phone. */
const JOBS = [
  { title: 'Heizung warten', hours: [7, 13], phone: '030 23125 012', address: 'Ahornweg 7, 34117 Kassel' },
  { title: 'Waschbecken tauschen', hours: [10], phone: null, address: null },
].map(({ title, hours, phone, address }, index) => ({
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
  customerPhone: phone,
  siteName: null,
  siteAddress: address,
  accessNotes: null,
  contactName: null,
  contactRole: null,
  contactPhone: null,
  project: null,
  instructions: [],
}));

// A changed contract stops the stand-in here, not a flow later.
const meOf = (name: string, asked: string | string[] | undefined) => {
  const inBoth = name === 'zweibetriebe';
  const memberships = [
    { organizationId: HAUSTECHNIK, name: 'Haustechnik Muster', role: 'employee' },
    { organizationId: BAEDER, name: 'Bäder Muster', role: 'employee' },
  ].slice(0, inBoth ? 2 : 1);
  // As the server does: the header selects among the person's own, else it is the first.
  const selected = memberships.find(({ organizationId }) => organizationId === asked) ?? memberships[0];
  return fieldSyncMeSchema.parse({
    userId: userIdOf(name),
    name: inBoth ? 'Toni Beispiel' : 'Kim Beispiel',
    organizationId: selected?.organizationId,
    memberships,
  });
};
const dayOf = (name: string, asked: string | string[] | undefined, revoked: boolean) => {
  const { userId, organizationId } = meOf(name, asked);
  return fieldSyncTodaySchema.parse({
    version: '1',
    berlinDate: new Date().toISOString().slice(0, 10),
    // Not midnight: a day must not end while a flow shows it.
    validUntil: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
    userId,
    organizationId,
    assignments: JOBS_OF[name] === organizationId && !revoked ? JOBS : [],
  });
};

const FIELD_SYNC_PATHS: readonly string[] = [
  FIELD_SYNC_ME_PATH,
  FIELD_SYNC_TODAY_PATH,
  FIELD_SYNC_CLOCK_PATH,
  FIELD_SYNC_OPERATIONS_PATH,
  OWN_TIME_PATH,
  MATERIAL_RECENT_PATH,
  MATERIAL_SEARCH_PATH,
];

/** `/api/field-sync/v1/jobs/<id>` and the documents below it. */
const ARTIFACT_PATH = /^\/api\/field-sync\/v1\/jobs\/([^/]+)\/artifacts\/([^/]+)$/;
const JOB_PATH = /^\/api\/field-sync\/v1\/jobs\/([^/]+)(\/documents)?$/;
/** `/api/field-sync/v1/uploads` and one photo below it. */
const UPLOAD_PATH = /^\/api\/field-sync\/v1\/uploads(?:\/([^/]+))?$/;
/** Where a ticket sends a photo's bytes: a session's own place, which needs no token. */
const STORAGE_PATH = /^\/stand-in\/storage\/([^/]+)\/([^/]+)$/;

const signInSchema = z.object({ email: z.string(), password: z.string() });
const refreshSchema = z.object({ refresh_token: z.string() });

/**
 * How a refused password differs from the made-up one, for the log of a flow whose right password
 * arrived wrong. It names no letter of what was typed.
 */
export function passwordDifference(typed: string): string {
  const from = [...PASSWORD].findIndex((letter, index) => letter !== typed[index]);
  const sorted = (text: string): string => [...text].sort().join('');
  const kind =
    typed.toLowerCase() === PASSWORD.toLowerCase()
      ? 'only upper or lower case'
      : sorted(typed) === sorted(PASSWORD)
        ? 'the same letters in another order'
        : 'other letters';
  return `${typed.length} of ${PASSWORD.length} letters, wrong from letter ${(from < 0 ? PASSWORD.length : from) + 1}, ${kind}`;
}

type SignedIn = {
  name: string;
  asked: number;
  tokens: number;
  /** Clocked out after each sign-in, so no flow starts with the time of the one before. */
  clocks: Map<string, ReturnType<typeof createStandInClock>>;
  corrections: ReturnType<typeof createStandInCorrections>;
};
const titleOf = (id: string): string => JOBS.find(({ jobId }) => jobId === id)?.title ?? 'Auftrag';

async function bytesOf(request: IncomingMessage): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of request) if (chunk instanceof Uint8Array) chunks.push(chunk);
  return Buffer.concat(chunks);
}
const bodyOf = async (request: IncomingMessage): Promise<unknown> =>
  JSON.parse((await bytesOf(request)).toString());

/** Starts both origins. `close` ends them. */
export async function startStandIn(port = STAND_IN_PORT, elsewherePort = ELSEWHERE_PORT) {
  const sessions = new Map<string, SignedIn>();
  const claims = new Map<string, string>();
  const visits = new Map<string, ReturnType<typeof createStandInOutcomes>>();
  function outcomesFor(owner: ReturnType<typeof meOf>, name: string) {
    const key = `${owner.userId}-${owner.organizationId}`;
    const outcomes =
      visits.get(key) ??
      createStandInOutcomes(
        owner,
        (jobId) =>
          !revoked && JOBS_OF[name] === owner.organizationId && JOBS.some((job) => job.jobId === jobId),
      );
    visits.set(key, outcomes);
    return outcomes;
  }
  const materials = new Map<string, ReturnType<typeof createStandInMaterial>>();
  function materialFor({ userId, organizationId }: ReturnType<typeof meOf>) {
    const key = `${userId}-${organizationId}`;
    const material = materials.get(key) ?? createStandInMaterial();
    materials.set(key, material);
    return material;
  }
  const evidence = new Map<string, ReturnType<typeof createStandInReports>>();
  function reportsFor({ userId, organizationId }: ReturnType<typeof meOf>, name: string) {
    const key = `${userId}-${organizationId}`;
    const reports =
      evidence.get(key) ??
      createStandInReports(
        `http://localhost:${port}/stand-in/storage/${key}`,
        { userId, organizationId },
        (jobId) => !revoked && JOBS_OF[name] === organizationId && JOBS.some((job) => job.jobId === jobId),
        claims,
        () => changeRevision,
      );
    evidence.set(key, reports);
    return reports;
  }
  /** What the redirect did: how often it was sent, and how many requests followed it. */
  const redirects = { sent: 0, followed: 0 };
  let changeRevision: boolean | 'void' = false;
  let connected = false;
  /** Whether the server refuses each new time, as in a closed period, and each new booking of material. */
  let refuses = false;
  /** Whether the server no longer answers this version of the app. */
  let outdated = false;
  /** Whether each job was taken from its person: the day is empty, and no pack is theirs. */
  let revoked = false;
  /** Whether something keeps each job from completing. */
  let blocked: boolean | 'changed' = false;
  let dictation = createStandInDictation();
  /** Whether each send waits for its answer until the flow sets the network again. */
  let held: PromiseWithResolvers<void> | undefined;
  /** How often a phone asked for documents. */
  let documentsAsked = 0;
  /** Who signed in last. */
  let latest: SignedIn | undefined;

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
    if (password !== PASSWORD) console.info(`[stand-in] refused a password: ${passwordDifference(password)}`);
    const name = nameOf(email);
    if (name === OFFLINE) return void request.socket.destroy();
    if (!Object.hasOwn(ANSWERS, name) || password !== PASSWORD)
      return json(response, 400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    const id = crypto.randomUUID();
    const session: SignedIn = {
      name,
      asked: 0,
      tokens: 0,
      clocks: new Map(),
      corrections: createStandInCorrections(),
    };
    sessions.set(id, session);
    latest = session;
    // They belong to the flow that asked for them, and the flows run in any order.
    refuses = false;
    outdated = false;
    revoked = false;
    blocked = false;
    dictation = createStandInDictation();
    grant(response, id, session);
  }
  async function refresh(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { refresh_token: id } = refreshSchema.parse(await bodyOf(request));
    const session = sessions.get(id);
    if (!session || session.name === 'beendet')
      return json(response, 400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
    grant(response, id, session);
  }
  /** One of the person's jobs of today, or its documents. As the server does, any other job is `forbidden`. */
  function answerJob(
    path: string,
    response: ServerResponse,
    owner: ReturnType<typeof meOf>,
    { name }: SignedIn,
  ): void {
    const [, id, documents] = JOB_PATH.exec(path) ?? [];
    const jobs = JOBS_OF[name] === owner.organizationId && !revoked ? JOBS : [];
    const job = jobs.find(({ jobId }) => jobId === id);
    if (!job) return json(response, 403, FORBIDDEN);
    const full = job === JOBS[0];
    if (!documents) {
      const pack = packOf(job, owner, full, reportsFor(owner, name).evidenceOf(job.jobId));
      const { items, overflow } = pack.materialLines;
      const materialLines = { items: materialFor(owner).counted(job.jobId, items), overflow };
      const executionState = outcomesFor(owner, name).stateOf(job.jobId, pack.executionState);
      return json(response, 200, { ...pack, materialLines, executionState });
    }
    documentsAsked += 1;
    json(response, 200, documentsOf(`http://localhost:${port}`, full));
  }
  async function answer(
    { pathname: path, searchParams }: URL,
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    // As the server does: before it looks at the person, and never to a request that names no version.
    if (outdated && request.headers[APP_HEADERS.version.toLowerCase()])
      return json(response, 426, UPDATE_REQUIRED);
    const [id = '', count] = (request.headers.authorization ?? '').replace('Bearer ', '').split('.');
    const session = sessions.get(id);
    const answers = session && ANSWERS[session.name];
    if (!answers) return json(response, 401, UNAUTHENTICATED.verdict);
    if (path === FIELD_SYNC_ME_PATH) session.asked += 1;
    const given = answers({ asked: session.asked, renewed: Number(count) > 1, connected });
    if (given === 'person') {
      const organization = request.headers['x-werkflow-organization'];
      const owner = meOf(session.name, organization);
      const reports = reportsFor(owner, session.name);
      const material = materialFor(owner);
      if (path === MATERIAL_RECENT_PATH) return json(response, 200, material.recent());
      if (path === MATERIAL_SEARCH_PATH)
        return json(response, 200, material.search(searchParams.get('q') ?? ''));
      const [, job, artifact] = ARTIFACT_PATH.exec(path) ?? [];
      if (job && artifact) {
        const result = reports.current(job, artifact);
        return json(response, 'code' in result ? (result.code === 'forbidden' ? 403 : 409) : 200, result);
      }
      if (path === '/api/field-sync/v1/uploads/discard-signature' && request.method === 'POST') {
        const answer = reports.discardSignature(await bodyOf(request));
        const status =
          answer.code === 'invalid'
            ? 400
            : answer.code === 'forbidden'
              ? 403
              : answer.outcome === 'conflict'
                ? 409
                : 200;
        return json(response, status, answer);
      }
      const [isUpload, documentId] = UPLOAD_PATH.exec(path) ?? [];
      if (isUpload) {
        const answer = documentId ? reports.stateOf(documentId) : reports.ticket(await bodyOf(request));
        if (answer && 'code' in answer) return json(response, 409, answer);
        return answer ? json(response, 200, answer) : json(response, 403, FORBIDDEN);
      }
      if (path === FIELD_SYNC_CLOCK_PATH || path === FIELD_SYNC_OPERATIONS_PATH) {
        const { userId, organizationId } = meOf(session.name, organization);
        const clock = session.clocks.get(organizationId) ?? createStandInClock(titleOf);
        session.clocks.set(organizationId, clock);
        if (path === FIELD_SYNC_CLOCK_PATH)
          return json(response, 200, clock.read({ userId, organizationId }));
        const body = await bodyOf(request);
        await held?.promise;
        if (reports.takes(body)) return json(response, 200, reports.take(body));
        const outcomes = outcomesFor(owner, session.name);
        if (outcomes.takes(body)) return json(response, 200, outcomes.take(body, blocked, clock.runsOn));
        const taker = isMaterialBooking(body) ? material : clock;
        return json(response, 200, session.corrections.take(body, refuses) ?? taker.take(body, refuses));
      }
      if (path === OWN_TIME_PATH) {
        const { userId, organizationId } = meOf(session.name, organization);
        const jobs = JOBS.map(({ jobId: id, jobNumber, title }) => ({ id, jobNumber, title }));
        const own = session.name === HAS_OWN_TIME ? jobs : null;
        return json(
          response,
          200,
          standInOwnTime({ userId, organizationId }, searchParams, own, session.corrections),
        );
      }
      if (JOB_PATH.test(path)) return answerJob(path, response, meOf(session.name, organization), session);
      const isMe = path === FIELD_SYNC_ME_PATH;
      return json(
        response,
        200,
        isMe ? meOf(session.name, organization) : dayOf(session.name, organization, revoked),
      );
    }
    if (given === 'cut') return void request.socket.destroy();
    if (given !== 'redirect') return json(response, given.status, given.verdict);
    redirects.sent += 1;
    response.writeHead(302, { Location: `http://localhost:${elsewherePort}/` }).end();
  }

  const standIn = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const { pathname, searchParams } = url;
    const started = performance.now();
    // A request without a line never reached this server.
    response.once('close', () => {
      const answer = response.writableFinished ? response.statusCode : 'no answer';
      const took = Math.round(performance.now() - started);
      console.info(
        `[stand-in] ${new Date().toISOString()} ${request.method} ${pathname}: ${answer}, ${took} ms`,
      );
    });
    const answered = async (): Promise<void> => {
      if (
        FIELD_SYNC_PATHS.includes(pathname) ||
        ARTIFACT_PATH.test(pathname) ||
        JOB_PATH.test(pathname) ||
        UPLOAD_PATH.test(pathname)
      )
        return answer(url, request, response);
      const [, owner, documentId] = STORAGE_PATH.exec(pathname) ?? [];
      if (owner && documentId) {
        const stored = evidence.get(owner)?.store(documentId, await bytesOf(request));
        return void response.writeHead(stored ? 200 : 403).end();
      }
      if (pathname === '/stand-in/reset-reports') {
        visits.clear();
        materials.clear();
        evidence.clear();
        claims.clear();
        return json(response, 200, {});
      }
      if (pathname === '/stand-in/reports')
        return json(
          response,
          200,
          latest ? reportsFor(meOf(latest.name, undefined), latest.name).arrived() : {},
        );
      if (pathname === '/auth/v1/logout') return void response.writeHead(204).end();
      if (pathname === '/stand-in/redirects') return json(response, 200, redirects);
      if (pathname === '/stand-in/network') {
        connected = searchParams.get('connected') === 'true';
        changeRevision =
          searchParams.get('changeRevision') === 'void'
            ? 'void'
            : searchParams.get('changeRevision') === 'true';
        if (searchParams.get('changeTravel') === 'true') latest?.corrections.changeTravel();
        refuses = searchParams.get('refuses') === 'true';
        outdated = searchParams.get('outdated') === 'true';
        revoked = searchParams.get('revoked') === 'true';
        const block = searchParams.get('blocked');
        blocked = block === 'changed' ? block : block === 'true';
        held?.resolve();
        held = searchParams.get('held') === 'true' ? Promise.withResolvers() : undefined;
        return json(response, 200, {});
      }
      if (pathname === '/stand-in/dictation') return json(response, 200, dictation(searchParams));
      if (pathname === '/stand-in/documents') return json(response, 200, { asked: documentsAsked });
      if (pathname === '/stand-in/document')
        return void response.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>Schaltplan</p>');
      if (pathname === '/stand-in/time') {
        let recorded = 0;
        for (const clock of latest?.clocks.values() ?? []) recorded += clock.recorded();
        return json(response, 200, { recorded });
      }
      if (pathname === '/stand-in/material')
        return json(response, 200, {
          recorded: latest ? materialFor(meOf(latest.name, undefined)).recorded().join(', ') : '',
        });
      if (pathname === '/stand-in/outcomes')
        return json(response, 200, {
          taken: latest ? outcomesFor(meOf(latest.name, undefined), latest.name).taken() : [],
        });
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

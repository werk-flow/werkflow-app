import { readLimitedText } from '../../lib/http/response-body';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { chromium, expect, type Page, type Request } from '@playwright/test';

import { supabaseProjectRefs } from '../../lib/security/production-access';
import { readStagingAgentKeys, type StagingAgentKeyName } from '../../lib/security/staging-agent-keys';
import {
  STAGING_ORIGIN,
  refusalOf,
  refusedOrigin,
  requestVerdict,
  strayPageCloser,
  type BrowserRequest,
} from '../../lib/testing/staging/boundary';
import {
  DAILY_TEST_MAILS,
  MAILS_PER_RUN,
  mailShareRefusal,
  testMailsIn,
  testMailsQuery,
  type Journey,
} from '../../lib/testing/staging/mail-share';
import { sendThroughBoundary } from '../../lib/testing/staging/route';
import {
  pendingInviteCodeQuery,
  photoAttemptsQuery,
  sandboxAnswer,
  scopedReadQuery,
  type ReadableTable,
  type ScopedRead,
  type StripeFacts,
} from '../../lib/testing/staging/readers';
import {
  OWNER_TEST,
  RETIRED_MARKER,
  RUN_ORGANIZATION_PATTERN,
  StagingFailure,
  actorRunId,
  failureText,
  factLine,
  originsFact,
  isRunId,
  keepsRetired,
  mayMark,
  namedStep,
  retentionRefusals,
  retireReason,
  retiredAs,
  runActorEmail,
  runMemberEmail,
  runActorsQuery,
  runOrganizationName,
  selectRuns,
  sweepPlan,
  type ActorRow,
  type Fact,
  type MemberRole,
  type OrganizationRow,
  type RetireReason,
  type RunRows,
} from '../../lib/testing/staging/runs';
import { uuidSchema } from '../../lib/validation/uuid';
import { z } from '../../lib/zod';
import { hydrated } from '../../tests/golden/support/steps/interaction';
import { checkoutFailureDetails } from './checkout';

// Staging journeys (.claude/skills/staging-journey/SKILL.md) use this machine's keys through
// lib/security/staging-agent-keys.ts. Print only ids and states. Never print a key, password,
// address or response body.

const checkout = resolve(import.meta.dir, '../..');
const MANAGEMENT_API = 'https://api.supabase.com/v1';
const TIMEOUT_MS = 30_000;

/** The agent keys a journey uses; the others in the key file, such as Browserbase's, are no journey's concern. */
const STAGING_JOURNEY_KEYS = [
  'SUPABASE_DEV_ACCESS_TOKEN',
  'SUPABASE_DEV_SECRET_KEY',
  'STRIPE_SANDBOX_KEY',
  'VERCEL_STAGING_BYPASS_SECRET',
] as const satisfies readonly StagingAgentKeyName[];

type PhotoClaim = { marker: string; actorId?: string };

export type Kit = {
  photoClaim?: PhotoClaim;
  devRef: string;
  keys: Readonly<Record<(typeof STAGING_JOURNEY_KEYS)[number], string>>;
  /** Values no printed line may hold; the actor's password joins once it exists. */
  secrets: string[];
  log(step: string, facts?: Readonly<Record<string, Fact>>): void;
};

/** The kit of a journey that `startJourney` let start. Creating an actor needs it; a cleanup does not. */
export type JourneyKit = Kit & { readonly journey: Journey };

/**
 * The kit with every journey key in its shape, or a throw that names the missing ones. An error that
 * escapes a journey prints only its redacted first line: Playwright's messages can list request headers.
 */
export function loadKit(): Kit {
  // Playwright's debug log lists request headers, the bypass among them.
  if (process.env.DEBUG || process.env.PWDEBUG || process.env.DEBUG_FILE)
    throw new StagingFailure(
      'Unset DEBUG, PWDEBUG and DEBUG_FILE: a staging journey runs without Playwright diagnostics.',
    );
  const read = readStagingAgentKeys();
  const refs = supabaseProjectRefs(checkout);
  if (read.file === 'missing' || !refs || refs.dev === refs.production)
    throw new StagingFailure(
      'Missing agent key file or staging project ref. Check with bun run agent-access:check.',
    );
  const missing = STAGING_JOURNEY_KEYS.map((name) => [name, read.verdicts[name]] as const).filter(
    ([, verdict]) => verdict !== 'ok',
  );
  if (missing.length)
    throw new StagingFailure(
      `Keys not in shape: ${missing.map(([name]) => name).join(', ')}. Run bun run agent-access:check.`,
    );
  const key = (name: StagingAgentKeyName): string => {
    const value = read.values.get(name);
    if (!value) throw new StagingFailure(`${name} is missing.`);
    return value;
  };
  const keys = {
    SUPABASE_DEV_ACCESS_TOKEN: key('SUPABASE_DEV_ACCESS_TOKEN'),
    SUPABASE_DEV_SECRET_KEY: key('SUPABASE_DEV_SECRET_KEY'),
    STRIPE_SANDBOX_KEY: key('STRIPE_SANDBOX_KEY'),
    VERCEL_STAGING_BYPASS_SECRET: key('VERCEL_STAGING_BYPASS_SECRET'),
  };
  const secrets = Object.values(keys);
  const escaped = (error: unknown) => {
    const kind = error instanceof StagingFailure ? 'stopped' : 'unexpected failure';
    console.error(`[staging] ${kind}: ${failureText(error, secrets)}`);
    process.exitCode = 1;
  };
  process.on('uncaughtException', escaped);
  process.on('unhandledRejection', escaped);
  return {
    devRef: refs.dev,
    keys,
    secrets,
    log: (step, facts) => console.log(factLine(step, facts, secrets)),
  };
}

/** A failure as one printable line (lib/testing/staging/runs.ts, `failureText`). */
export function failureLine(kit: Kit, error: unknown): string {
  return failureText(error, kit.secrets);
}

async function call(url: string, init: RequestInit): Promise<Response> {
  // BUN_CONFIG_VERBOSE_FETCH in the environment would print the key's header.
  return fetch(url, {
    ...init,
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    verbose: false,
  });
}

/** A JSON answer, or a throw naming the step and the status, never the body or a parser's quote of it. */
async function json(response: Response, step: string): Promise<unknown> {
  if (!response.ok) {
    await response.body?.cancel();
    throw new StagingFailure(`${step} answered ${response.status}.`);
  }
  const text = await readLimitedText(response, 4 * 1024 * 1024);
  try {
    return JSON.parse(text);
  } catch {
    throw new StagingFailure(`${step} answered ${response.status} without JSON.`);
  }
}

/** The kit for `journey`, once its mails fit the day's share of test mails (lib/testing/staging/mail-share.ts). */
export async function startJourney(journey: Journey): Promise<JourneyKit> {
  const kit = loadKit();
  const used = await testMailsToday(kit);
  const refusal = mailShareRefusal(journey, used);
  if (refusal) throw new StagingFailure(refusal);
  kit.log('test mails', { today: used, planned: MAILS_PER_RUN[journey], share: DAILY_TEST_MAILS });
  return { ...kit, journey };
}

async function testMailsToday(kit: Kit): Promise<number> {
  try {
    const response = await call(
      `${MANAGEMENT_API}/projects/${kit.devRef}/analytics/endpoints/logs?${testMailsQuery(new Date())}`,
      { headers: { Authorization: `Bearer ${kit.keys.SUPABASE_DEV_ACCESS_TOKEN}` } },
    );
    return testMailsIn(await json(response, 'The staging log query'));
  } catch (error) {
    throw new StagingFailure(
      `Today's test mails cannot be counted, so the journey does not start: ${failureLine(kit, error)}`,
    );
  }
}

// --- Read staging through the read-only Management API endpoint ---

async function readOnlySql(kit: Kit, query: string, parameters: readonly string[]): Promise<unknown[]> {
  const response = await call(`${MANAGEMENT_API}/projects/${kit.devRef}/database/query/read-only`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${kit.keys.SUPABASE_DEV_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, parameters }),
  });
  return z.array(z.unknown()).parse(await json(response, 'The staging query'));
}

/** The run's own organization; only `runOrganization` makes one, so a reader never takes another id. */
export type RunOrganization = { readonly runId: string; readonly id: string; readonly adminId: string };
const runOrganizations = new WeakSet<RunOrganization>();

/** The organization named for the actor's run that the actor administers, and no other. */
export async function runOrganization(kit: Kit, actor: Actor): Promise<RunOrganization> {
  if (!issuedActors.has(actor)) throw new StagingFailure('Use the actor createActor made.');
  const rows = z
    .array(z.object({ id: uuidSchema }))
    .parse(
      await readOnlySql(kit, 'select id from public.organizations where name = $1 and admin_id = $2::uuid', [
        runOrganizationName(actor.runId),
        actor.id,
      ]),
    );
  const [row] = rows;
  if (!row || rows.length > 1)
    throw new StagingFailure(`Found ${rows.length} organizations for run ${actor.runId}.`);
  const organization = Object.freeze({ runId: actor.runId, id: row.id, adminId: actor.id });
  runOrganizations.add(organization);
  return organization;
}

/** One table's rows of the run's organization, allowlisted columns only (lib/testing/staging/readers.ts). */
export async function readDev<T extends ReadableTable>(
  kit: Kit,
  organization: RunOrganization,
  read: Omit<ScopedRead<T>, 'organizationId'>,
): Promise<Record<string, unknown>[]> {
  if (!runOrganizations.has(organization))
    throw new StagingFailure('Read only the run organization runOrganization found.');
  const { query, parameters } = scopedReadQuery({ ...read, organizationId: organization.id });
  return z.array(z.record(z.string(), z.unknown())).parse(await readOnlySql(kit, query, parameters));
}

export async function readPhotoAttempts(
  kit: Kit,
  organization: RunOrganization,
  caseId: string,
): Promise<unknown[]> {
  if (!runOrganizations.has(organization))
    throw new StagingFailure('Read only the run organization runOrganization found.');
  const { query, parameters } = photoAttemptsQuery(organization.id, caseId);
  return readOnlySql(kit, query, parameters);
}

const actorRows = z.array(
  z.object({
    id: uuidSchema,
    email: z.string(),
    created_at: z.string(),
    run_marker: z.string().nullable(),
    retired_marker: z.string().nullable(),
  }),
);
const organizationRows = z.array(z.object({ id: uuidSchema, name: z.string(), admin_id: uuidSchema }));

/** Read marked actors and candidate organizations. `selectRuns` checks ownership before cleanup. */
async function readRunRows(
  kit: Kit,
  solo: string | null,
): Promise<{ actors: ActorRow[]; organizations: OrganizationRow[] }> {
  const actorsRead = runActorsQuery(solo);
  const [actors, organizations] = await Promise.all([
    readOnlySql(kit, actorsRead.query, actorsRead.parameters),
    solo === null
      ? readOnlySql(kit, 'select id, name, admin_id from public.organizations where name like $1', [
          RUN_ORGANIZATION_PATTERN,
        ])
      : readOnlySql(kit, 'select id, name, admin_id from public.organizations where name = $1', [
          runOrganizationName(solo),
        ]),
  ]);
  return {
    actors: actorRows.parse(actors).map((row) => ({
      id: row.id,
      email: row.email,
      createdAt: row.created_at,
      runMarker: row.run_marker,
      retiredMarker: row.retired_marker,
    })),
    organizations: organizationRows
      .parse(organizations)
      .map((row) => ({ id: row.id, name: row.name, adminId: row.admin_id })),
  };
}

/**
 * The code of the run organization's one pending invite for `role`, which only its invitee may use. It
 * joins the values no printed line may hold (lib/testing/staging/readers.ts, `pendingInviteCodeQuery`).
 */
export async function pendingInviteCode(
  kit: Kit,
  organization: RunOrganization,
  role: MemberRole,
): Promise<string> {
  if (!runOrganizations.has(organization))
    throw new StagingFailure('Read only the run organization runOrganization found.');
  const { query, parameters } = pendingInviteCodeQuery(organization.id, role);
  const rows = z
    .array(z.object({ invite_code: uuidSchema }))
    .parse(await readOnlySql(kit, query, parameters));
  const [row] = rows;
  if (!row || rows.length > 1) throw new StagingFailure(`Found ${rows.length} pending ${role} invites.`);
  kit.secrets.push(row.invite_code);
  return row.invite_code;
}

/** A Stripe sandbox object, or a list's items, as allowed fields; a live answer throws (lib/testing/staging/readers.ts). */
export async function readStripe(kit: Kit, path: string): Promise<StripeFacts[]> {
  const response = await call(`https://api.stripe.com/v1/${path}`, {
    headers: { Authorization: `Bearer ${kit.keys.STRIPE_SANDBOX_KEY}` },
  });
  return sandboxAnswer(await json(response, 'The Stripe read'));
}

// --- The actor: a confirmed staging user through the secret key, so no sign-up mail goes out ---

export type Actor = {
  readonly runId: string;
  readonly id: string;
  readonly email: string;
  readonly password: string;
};
/** Actors this kit created or re-keyed after checking their run marker; no caller makes one. */
const issuedActors = new WeakSet<Actor>();
/** The run marker in the user's app metadata, which only the secret key can write. */
const RUN_MARKER = 'werkflow_agent_run';
const ISSUANCE = 'werkflow_agent_issuance';
const JOURNEY = 'werkflow_agent_journey';

function issue(actor: Actor): Actor {
  const issued = Object.freeze({ ...actor });
  issuedActors.add(issued);
  return issued;
}

function authAdmin(kit: Kit, path: string, init: RequestInit = {}): Promise<Response> {
  const secret = kit.keys.SUPABASE_DEV_SECRET_KEY;
  return call(`https://${kit.devRef}.supabase.co/auth/v1/admin/${path}`, {
    ...init,
    headers: { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
  });
}

const userAnswer = z.object({
  id: uuidSchema,
  email: z.string(),
  app_metadata: z.record(z.string(), z.unknown()).default({}),
});

function matchesRun(user: z.infer<typeof userAnswer>, runId: string, claim: PhotoClaim | undefined) {
  const metadata = user.app_metadata;
  return (
    metadata[RUN_MARKER] === runId &&
    (!claim ||
      (metadata[JOURNEY] === 'photo-link' &&
        metadata[ISSUANCE] === claim.marker &&
        (!claim.actorId || claim.actorId === user.id)))
  );
}

/** The run's folder under the gitignored `.agent-logs/`, private to this user. */
function runFolder(runId: string): string {
  if (!isRunId(runId)) throw new StagingFailure('No run id.');
  const folder = join(checkout, '.agent-logs', 'staging', runId);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  chmodSync(folder, 0o700);
  return folder;
}

function newPassword(): string {
  return `${randomBytes(24).toString('base64url')}-Aa1`;
}

/** Writes one file into the run's private folder and answers its path, the only part a line may print. */
export function writePrivate(runId: string, name: string, content: string | Uint8Array): string {
  const file = join(runFolder(runId), name);
  writeFileSync(file, content, { mode: 0o600 });
  return file;
}

/** The kit whose next Admin the staging app releases automations for (lib/org/photo-journey-release.ts). */
function withPhotoClaim(kit: JourneyKit): JourneyKit & { photoClaim: PhotoClaim } {
  const photoClaim: PhotoClaim = { marker: randomBytes(24).toString('hex') };
  kit.secrets.push(photoClaim.marker);
  return { ...kit, photoClaim };
}

/** An Admin like the photo journey's own. The caller cleans its run with the plain kit. */
export async function createPhotoAdmin(kit: JourneyKit, runId: string): Promise<Actor> {
  return createActor(withPhotoClaim(kit), runId);
}

/**
 * A confirmed actor with a simulated delivery address for Admin billing mail or a member invitation.
 */
export async function createActor(kit: JourneyKit, runId: string, invitedAs?: MemberRole): Promise<Actor> {
  const email = invitedAs ? runMemberEmail(runId, invitedAs) : runActorEmail(runId);
  const password = newPassword();
  kit.secrets.push(password);
  // Before the account exists: a write that fails then leaves nobody on staging the caller cannot name.
  writePrivate(runId, 'actor.json', JSON.stringify({ runId, email, password }));
  const claim = kit.photoClaim;
  const created = userAnswer.parse(
    await json(
      await authAdmin(kit, 'users', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          email_confirm: true,
          app_metadata: {
            [RUN_MARKER]: runId,
            ...(claim && { [JOURNEY]: 'photo-link', [ISSUANCE]: claim.marker }),
          },
          user_metadata: { first_name: 'Agent', last_name: runId },
        }),
      }),
      'Creating the actor',
    ),
  );
  if (claim) claim.actorId = created.id;
  if (created.email !== email || !matchesRun(created, runId, claim))
    throw new StagingFailure('The created user carries another address or no run marker.');
  return issue({ runId, id: created.id, email, password });
}

async function checkedActor(kit: Kit, actorId: string, runId: string) {
  const user = userAnswer.parse(await json(await authAdmin(kit, `users/${actorId}`), 'Reading the actor'));
  const claim = kit.photoClaim;
  if (
    user.id !== actorId ||
    (claim ? user.email !== runActorEmail(runId) : actorRunId(user.email) !== runId) ||
    !matchesRun(user, runId, claim)
  )
    throw new StagingFailure('The user does not carry its run address and marker; nothing changed.');
  return user;
}

/**
 * The run's actor with a new password set through the secret key, so a cleanup works from any machine
 * and after any other machine's attempt. The user must still carry the run's address and run marker.
 */
async function actorFor(kit: Kit, run: RunRows, named: boolean): Promise<Actor | 'retired'> {
  const user = await checkedActor(kit, run.actorId, run.runId);
  // Another machine's cleanup retired it after this one queried staging.
  const retired = retiredAs(user.app_metadata[RETIRED_MARKER]);
  if (keepsRetired(retired, named)) {
    kit.log('retired', { run: run.runId, actor: run.actorId, reason: retired });
    return 'retired';
  }
  const password = newPassword();
  kit.secrets.push(password);
  await json(
    await authAdmin(kit, `users/${run.actorId}`, { method: 'PUT', body: JSON.stringify({ password }) }),
    'Setting the actor password',
  );
  return issue({ runId: run.runId, id: run.actorId, email: user.email, password });
}

// --- The browser: staging pages only, the bypass to staging's host only ---

/**
 * Runs `journey` on a fresh browser whose pages come from staging only, with the bypass sent to
 * staging's host only (lib/testing/staging/boundary.ts), and closes it after. A refused page in the
 * journey's own page fails the journey with its origin, whatever else failed; a refused page in another
 * page, such as a popup Stripe opens, closes that page (`refusalOf`). It takes no screenshot: a page may
 * render a provider's error body.
 */
export async function withStagingBrowser<T>(
  kit: Kit,
  journey: (page: Page) => Promise<T>,
  photoOrganization?: RunOrganization,
): Promise<T> {
  if (photoOrganization && !runOrganizations.has(photoOrganization))
    throw new StagingFailure('Allow photos only for the run organization runOrganization found.');
  if (photoOrganization)
    await requireSoloActor(kit, photoOrganization.adminId, [photoOrganization.id], photoOrganization.runId);
  const browser = await chromium.launch({ channel: 'chromium' });
  const refused = new Set<string>();
  const blocked = new Set<string>();
  // The page the journey drives.
  const own: { page: Page | null } = { page: null };
  let outcome: { result: T } | { error: unknown };
  try {
    // No service worker: its requests pass no route, so they would miss the bypass.
    const context = await browser.newContext({
      baseURL: STAGING_ORIGIN,
      serviceWorkers: 'block',
      locale: 'de-DE',
      timezoneId: 'Europe/Berlin',
    });
    const strays = strayPageCloser<Request, Page>({
      pageOf,
      journeyPage: () => own.page,
      close: (stray) =>
        void stray
          .close()
          .catch(
            () => /* -- Closing an unrelated stray tab cannot determine the journey result. */ undefined,
          ),
    });
    context.on('page', () => strays.pageOpened());
    const secret = kit.keys.VERCEL_STAGING_BYPASS_SECRET;
    await context.route('**/*', async (route) => {
      const request = route.request();
      const asked = {
        url: request.url(),
        navigation: request.isNavigationRequest(),
        mainFrame: isMainFrame(request),
      };
      const refuse = (hop: BrowserRequest, fatal = false) => {
        const refusal = refusalOf(hop, pageOf(request) === own.page);
        (fatal || refusal === 'fail' ? refused : blocked).add(refusedOrigin(hop.url));
        if (refusal === 'close') strays.refused(request);
      };
      try {
        await sendThroughBoundary(
          {
            request: { ...asked, method: request.method(), headers: request.headers() },
            fetch: (options) => route.fetch(options),
            fulfill: (response) => route.fulfill({ response }),
            fulfillPage: (body) => route.fulfill({ status: 200, contentType: 'text/html', body }),
            abort: () => route.abort('blockedbyclient'),
          },
          kit.devRef,
          secret,
          refuse,
          photoOrganization?.id,
        );
      } catch {
        // A failed fetch's error lists the request's headers, the bypass among them: dropped unread.
        await route
          .abort('failed')
          .catch(
            () =>
              /* -- The failed route is aborted; an already ended route cannot become a successful response. */ undefined,
          );
      }
    });
    // WebSockets bypass request routing. Allow only staging's Supabase project.
    await context.routeWebSocket(/.*/, async (socket) => {
      const asked = { url: socket.url(), navigation: false, mainFrame: false };
      if (requestVerdict(asked, kit.devRef) === 'elsewhere') socket.connectToServer();
      else {
        blocked.add(refusedOrigin(asked.url));
        await socket.close();
      }
    });
    const page = await context.newPage();
    own.page = page;
    try {
      outcome = { result: await journey(page) };
    } catch (error) {
      outcome = { error };
    }
    if (blocked.size) kit.log('blocked', { origins: originsFact(blocked, kit.secrets) });
  } finally {
    await browser.close();
  }
  // Read after the close, so a hop refused while the browser closed still fails the journey.
  if (refused.size) {
    // The refusal wins, but the journey's own failure still names the step it stopped at.
    if ('error' in outcome) kit.log('journey failure', { reason: failureLine(kit, outcome.error) });
    throw new StagingFailure(`The browser refused requests to: ${[...refused].join(', ')}.`);
  }
  if ('error' in outcome) throw outcome.error;
  return outcome.result;
}

/**
 * Whether a request belongs to its page's main frame. A popup's first navigation is routed before its
 * frame exists, and Playwright then throws: that request is the new page's main frame.
 */
function isMainFrame(request: Request): boolean {
  try {
    return request.frame().parentFrame() === null;
  } catch {
    return request.isNavigationRequest();
  }
}

/**
 * The page a request belongs to, or null for a popup's first navigation, routed before Playwright
 * reported its page; once the popup is reported, the same request names it.
 */
function pageOf(request: Request): Page | null {
  try {
    return request.frame().page();
  } catch {
    // -- A service-worker request has no page; it cannot be selected as a stray page to close.
    return null;
  }
}

export async function signIn(page: Page, actor: Actor): Promise<void> {
  await page.goto('/login');
  await hydrated(page);
  await page.getByRole('textbox', { name: /^E-Mail/ }).fill(actor.email);
  await page.getByRole('textbox', { name: /^Passwort/ }).fill(actor.password);
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  // The sign-in loads `/`, which then sends the browser on. A page opened in between is aborted.
  await page.waitForURL(({ pathname }) => pathname !== '/' && pathname !== '/login', { timeout: TIMEOUT_MS });
}

/** How a journey pays in the sandbox Checkout: Stripe's test card, or its test IBAN that debits at once. */
export type CheckoutMethod = 'card' | 'sepa';

/**
 * Pays the open sandbox Checkout as a payer does, with Stripe's test card or test SEPA account, and
 * waits for staging's onboarding page, where the return lands. Each step waits for Stripe's own state and names itself when it
 * fails. Stripe turns the one address field into street, postcode and town fields on its own after
 * the street is typed, since the kit blocks its address search; the kit waits for that, then submits once.
 */
export async function payInCheckout(page: Page, method: CheckoutMethod): Promise<void> {
  const form = page.frameLocator('iframe[src*="elements-inner"]').first();
  const submit = form.getByRole('button', { name: 'Kostenpflichtig abonnieren' });
  const step = (name: string, run: () => Promise<void>) =>
    namedStep(name, run, () => checkoutFailureDetails(page, form, submit));
  await step('Checkout loaded', () =>
    expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\//, { timeout: TIMEOUT_MS }),
  );
  await step(`${method} selected`, async () => {
    await form
      .getByRole('button', { name: method === 'card' ? 'Karte' : 'SEPA-Lastschrift', exact: true })
      .click({ timeout: TIMEOUT_MS * 2 });
    if (method === 'card') {
      await form.getByRole('textbox', { name: 'Kartennummer' }).fill('4242424242424242');
      await form.getByRole('textbox', { name: 'Ablaufdatum (MM/JJ)' }).fill('12/34');
      await form.getByRole('textbox', { name: 'Sicherheitscode' }).fill('123');
    } else {
      await form.getByRole('textbox', { name: 'IBAN' }).fill('DE89370400440532013000');
    }
    await form.getByRole('textbox', { name: 'Vollständiger Name' }).fill('Agenten-Test');
  });
  await step('address shows postcode and town', async () => {
    await form.getByRole('combobox', { name: 'Adresse', exact: true }).fill('Teststraße 1');
    // The street moves into the expanded form's first line; postcode and town appear beside it.
    await expect(form.getByRole('combobox', { name: 'Adresszeile 1' })).toHaveValue('Teststraße 1', {
      timeout: TIMEOUT_MS,
    });
    await form.getByRole('textbox', { name: 'Postleitzahl' }).fill('10115');
    await form.getByRole('textbox', { name: 'Ort' }).fill('Berlin');
  });
  await step('submit reached onboarding', async () => {
    await expect(submit).toBeEnabled({ timeout: TIMEOUT_MS });
    await submit.click();
    // The return route redirects to onboarding in a second navigation: one wait covers both hops.
    await expect(page).toHaveURL(new RegExp(`^${STAGING_ORIGIN}/onboarding/create-organization`), {
      timeout: TIMEOUT_MS * 2,
    });
  });
}

/**
 * The first answer of `read` that is not null, read again every few seconds for at most `timeoutMs`:
 * a bounded wait on the changed fact, never a fixed delay. A read that throws ends the wait with its
 * error; no answer in time throws a failure naming `waitingFor`.
 */
export async function waitFor<T>(
  waitingFor: string,
  read: () => Promise<T | null>,
  timeoutMs: number,
): Promise<T> {
  // A holder, not a variable: the poll's callback sets it, which a narrowed `let` would hide.
  const seen: { answer: { value: T } | { error: unknown } | null } = { answer: null };
  try {
    await expect
      .poll(
        async () => {
          try {
            const value = await read();
            if (value !== null) seen.answer = { value };
          } catch (error) {
            seen.answer = { error };
          }
          return seen.answer !== null;
        },
        { timeout: timeoutMs, intervals: [2_000, 5_000] },
      )
      .toBe(true);
  } catch {
    // -- The check below throws a sanitized failure when polling produced no answer.
  }
  const { answer } = seen;
  if (answer === null) throw new StagingFailure(`No ${waitingFor} within ${timeoutMs / 1000} s.`);
  if ('error' in answer) throw answer.error;
  return answer.value;
}

// --- The cleanup: through the app's own deletion paths ---

/**
 * Deletes the actor's organization in its settings, as its Admin does, and answers no refusals; or
 * answers the codes of the app's refusal, which its dialog names instead of asking for the name.
 */
async function deleteOrganization(page: Page, organizationName: string): Promise<string[]> {
  await page.goto('/einstellungen/organisation');
  await hydrated(page);
  await page.getByRole('button', { name: 'Organisation löschen', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Organisation löschen' });
  await expect(dialog).toBeVisible({ timeout: TIMEOUT_MS });
  // The page read the deletion scope before it rendered, so the open dialog already holds its refusal.
  const refusals = retentionRefusals(await dialog.getAttribute('data-retention-refusals'));
  if (refusals.length) return refusals;
  await dialog.getByRole('textbox').fill(organizationName);
  await dialog.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expect(page).toHaveURL(/\/onboarding\/start|\/dashboard/, { timeout: TIMEOUT_MS });
  return [];
}

/** Deletes the account on the onboarding page, which ends a paid reservation at Stripe first. */
async function deleteAccount(page: Page): Promise<void> {
  await page.goto('/onboarding/start');
  await hydrated(page);
  await page.getByRole('button', { name: 'Konto löschen', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Konto löschen?' });
  await dialog.getByRole('button', { name: 'Konto löschen' }).click();
  await expect(page).toHaveURL(/\/login\?message=account_deleted/, { timeout: TIMEOUT_MS });
}

const SUBSCRIPTION_ID = /^sub_[A-Za-z0-9]+$/;
const CUSTOMER_ID = /^cus_[A-Za-z0-9]+$/;
/** The states after which Stripe never debits a subscription again. */
const ENDED_SUBSCRIPTION_STATES = new Set(['canceled', 'incomplete_expired']);

/**
 * Cancels a sandbox subscription at once, as the app does before it deletes an organization; one that
 * already ended stays as it is.
 */
async function cancelSandboxSubscription(kit: Kit, subscriptionId: string): Promise<void> {
  if (!SUBSCRIPTION_ID.test(subscriptionId)) throw new StagingFailure('No subscription id.');
  const [current] = await readStripe(kit, `subscriptions/${subscriptionId}`);
  if (ENDED_SUBSCRIPTION_STATES.has(String(current?.status))) return;
  const response = await call(`https://api.stripe.com/v1/subscriptions/${subscriptionId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${kit.keys.STRIPE_SANDBOX_KEY}` },
  });
  const [canceled] = sandboxAnswer(await json(response, 'Cancelling the sandbox subscription'));
  if (canceled?.status !== 'canceled')
    throw new StagingFailure(`The sandbox subscription ${subscriptionId} is not canceled.`);
  kit.log('subscription canceled', { subscription: subscriptionId });
}

/**
 * Marks a run's actor as retired in its app metadata, through the secret key that created it. The user
 * must still carry the run's address and run marker; the write adds the reason and keeps every other key.
 */
async function markRetired(kit: Kit, actorId: string, runId: string, reason: RetireReason): Promise<void> {
  const user = await checkedActor(kit, actorId, runId);
  if (!mayMark(user.app_metadata[RETIRED_MARKER], reason))
    throw new StagingFailure(`Actor ${actorId} carries a mark that stays.`);
  const marked = userAnswer.parse(
    await json(
      await authAdmin(kit, `users/${actorId}`, {
        method: 'PUT',
        body: JSON.stringify({ app_metadata: { [RETIRED_MARKER]: reason } }),
      }),
      'Marking the actor retired',
    ),
  );
  if (marked.app_metadata[RUN_MARKER] !== runId || marked.app_metadata[RETIRED_MARKER] !== reason)
    throw new StagingFailure(`Actor ${actorId} does not carry its run and retired markers.`);
  kit.log('retired', { run: runId, actor: actorId, reason });
}

/**
 * Keeps a complete business for the owner's own test: the sweep of old runs leaves its actors, and
 * `staging:cleanup -- --run <run id> --actor <actor id>` still removes each. The Admin comes last, as in `retireRun`.
 */
export async function keepForOwner(kit: Kit, members: readonly Actor[], admin: Actor): Promise<void> {
  for (const actor of [...members, admin]) {
    if (!issuedActors.has(actor)) throw new StagingFailure('Use the actor createActor made.');
    await markRetired(kit, actor.id, actor.runId, OWNER_TEST);
  }
}

/**
 * Retires the run whose organization the app keeps for `reason`. It cancels the organization's sandbox
 * subscriptions, then marks each member that is a run's actor, and the Admin last, so a cleanup after a
 * failed step repeats the whole retirement. The organization and recorded time stay intact.
 */
async function retireRun(
  kit: Kit,
  admin: Actor,
  organizationId: string,
  reason: RetireReason,
  runActors: readonly ActorRow[],
): Promise<void> {
  const organization = await runOrganization(kit, admin);
  if (organization.id !== organizationId)
    throw new StagingFailure(`Organization ${organizationId} is not the run's own.`);
  // The refusal came from the actor's active organization: it is the run's only when the actor
  // administers no other.
  await requireAdministered(kit, admin.id, 1);
  const billing = z
    .array(
      z.object({ stripe_customer_id: z.string().nullable(), stripe_subscription_id: z.string().nullable() }),
    )
    .parse(
      await readDev(kit, organization, {
        table: 'werkflow_subscriptions',
        columns: ['stripe_customer_id', 'stripe_subscription_id'],
      }),
    );
  // Stripe's own list too: a subscription its webhook has not recorded yet still debits.
  const subscriptionIds = new Set(billing.flatMap((row) => row.stripe_subscription_id ?? []));
  for (const { stripe_customer_id: customerId } of billing) {
    if (customerId === null) continue;
    if (!CUSTOMER_ID.test(customerId)) throw new StagingFailure('No customer id.');
    const listed = await readStripe(kit, `subscriptions?customer=${customerId}&status=all&limit=100`);
    if (listed.length === 100)
      throw new StagingFailure(`Customer ${customerId} has 100 subscriptions or more.`);
    for (const { id } of listed) if (typeof id === 'string') subscriptionIds.add(id);
  }
  for (const subscriptionId of subscriptionIds) await cancelSandboxSubscription(kit, subscriptionId);
  const memberIds = new Set(
    z
      .array(z.object({ user_id: uuidSchema }))
      .parse(await readDev(kit, organization, { table: 'organization_members', columns: ['user_id'] }))
      .map((row) => row.user_id),
  );
  // Only a run's own actors carry marks: any other member is never touched.
  const members = runActors.flatMap((row) => {
    const runId = actorRunId(row.email);
    return row.id !== admin.id && memberIds.has(row.id) && runId !== null && row.runMarker === runId
      ? [{ id: row.id, runId }]
      : [];
  });
  // A member's own organization would be skipped with it: such a member's run is cleaned on its own.
  for (const member of members) await requireAdministered(kit, member.id, 0);
  for (const member of members) await markRetired(kit, member.id, member.runId, reason);
  await markRetired(kit, admin.id, admin.runId, reason);
}

/** Throws unless the actor administers exactly `expected` organizations on staging, whatever their names. */
async function requireAdministered(kit: Kit, actorId: string, expected: number): Promise<void> {
  const administered = z
    .array(z.object({ id: uuidSchema }))
    .parse(
      await readOnlySql(kit, 'select id from public.organizations where admin_id = $1::uuid', [actorId]),
    );
  if (administered.length !== expected)
    throw new StagingFailure(`Actor ${actorId} administers ${administered.length} organizations.`);
}

// A solo journey never joins or invites anyone. Refuse a changed membership before acting as the Admin.
async function requireSoloActor(
  kit: Kit,
  actorId: string,
  organizations: readonly string[],
  runId: string,
): Promise<void> {
  if (organizations.length > 1) throw new StagingFailure('Expected at most one run organization.');
  const unsafe = await readOnlySql(
    kit,
    `select 1 from public.organization_members
    where (user_id = $1::uuid and organization_id is distinct from nullif($2, '')::uuid)
       or (organization_id = nullif($2, '')::uuid and user_id <> $1::uuid)
    union all select 1 from public.organizations where admin_id = $1::uuid and id is distinct from nullif($2, '')::uuid
    union all select 1 where $2 <> '' and not exists (
      select 1 from public.organizations where id = nullif($2, '')::uuid and admin_id = $1::uuid and name = $3
    )`,
    [uuidSchema.parse(actorId), organizations[0] ?? '', runOrganizationName(runId)],
  );
  if (unsafe.length) throw new StagingFailure('Unexpected membership or organization. Nothing changed.');
}

/**
 * Removes one run's rows through the app: each organization in its settings, then the account. When the
 * app keeps an organization for recorded working time, it retires the run instead; any other refusal
 * fails.
 */
async function cleanUpRun(
  kit: Kit,
  run: RunRows,
  organizationNames: ReadonlyMap<string, string>,
  runActors: readonly ActorRow[],
  named: boolean,
): Promise<void> {
  // A member of an organization retired earlier in this cleanup, or by another machine, went with it.
  const actor = await actorFor(kit, run, named);
  if (actor === 'retired') return;
  const kept = await withStagingBrowser(kit, async (page) => {
    await signIn(page, actor);
    for (const id of run.organizationIds) {
      const name = organizationNames.get(id);
      if (!name) throw new StagingFailure(`No name for organization ${id}.`);
      // Each deletion moves the active organization to the next one, or to the onboarding page.
      const refusals = await deleteOrganization(page, name);
      if (refusals.length) return { organizationId: id, refusals };
      kit.log('organization deleted', { run: run.runId, organization: id });
    }
    await deleteAccount(page);
    return null;
  });
  if (kept === null) {
    kit.log('actor deleted', { run: run.runId, actor: run.actorId });
    return;
  }
  const reason = retireReason(kept.refusals);
  if (reason === null)
    throw new StagingFailure(`The app refused to delete organization ${kept.organizationId}.`);
  await retireRun(kit, actor, kept.organizationId, reason, runActors);
}

/**
 * Remove one run, or with `null` all runs older than a day. Skip and report retired runs. With `actorId`
 * the cleanup reaches only that actor, and removes an owner's test business too.
 * Verify on staging that every selected run is gone or retired.
 */
export async function cleanUp(
  kit: Kit,
  runId: string | null,
  actorId: string | null = null,
): Promise<boolean> {
  const solo = kit.photoClaim ? runId : null;
  const named = actorId !== null;
  try {
    const before = await readRunRows(kit, solo);
    const plan = sweepPlan(
      selectRuns(before.actors, before.organizations, runId, new Date(), actorId),
      named,
    );
    for (const run of plan.retired)
      kit.log('retired', { run: run.runId, actor: run.actorId, reason: run.retired });
    const names = new Map(before.organizations.map((row) => [row.id, row.name]));
    let passed = true;
    for (const run of plan.clean) {
      try {
        if (solo !== null) await requireSoloActor(kit, run.actorId, run.organizationIds, solo);
        await cleanUpRun(kit, run, names, before.actors, named);
      } catch (error) {
        passed = false;
        kit.log('cleanup failed', { run: run.runId, actor: run.actorId, reason: failureLine(kit, error) });
      }
    }
    const after = await readRunRows(kit, solo);
    const { clean: left, retired } = sweepPlan(
      selectRuns(after.actors, after.organizations, runId, new Date(), actorId),
      named,
    );
    const missing = solo !== null && !before.actors.length && !after.actors.length;
    if (
      solo !== null &&
      after.organizations.some(
        (org) => ![...left, ...retired].some((run) => run.organizationIds.includes(org.id)),
      )
    ) {
      kit.log('organization left without its marked Admin', { run: solo });
      passed = false;
    }
    for (const run of left)
      kit.log('left on staging', {
        run: run.runId,
        actor: run.actorId,
        organizations: run.organizationIds.join(',') || 'none',
      });
    kit.log('cleanup', {
      selected: plan.clean.length + plan.retired.length,
      retired: retired.length,
      left: missing ? 'unknown' : left.length,
    });
    return !missing && passed && left.length === 0;
  } catch (error) {
    // A failed staging query cannot confirm deletion.
    kit.log('cleanup failed', { run: runId, reason: failureLine(kit, error) });
    return false;
  }
}

/**
 * Removes the actors one journey made, each Admin before its members, and answers those left. A member's
 * account goes only after its Admin's organization, so an actor that failed gets one more pass.
 */
export async function cleanUpActors(kit: Kit, actors: readonly Actor[]): Promise<readonly Actor[]> {
  let left = actors;
  for (let pass = 0; pass < 2; pass += 1) {
    const failed: Actor[] = [];
    for (const actor of left) if (!(await cleanUp(kit, actor.runId, actor.id))) failed.push(actor);
    left = failed;
  }
  return left;
}

/** The photo journey owns one Admin and no invitees. Its cleanup never sweeps another run. */
export async function runPhotoJourney(
  kit: JourneyKit,
  runId: string,
  journey: (actor: Actor) => Promise<void>,
): Promise<boolean> {
  kit.log('run', { run: runId });
  const scoped = withPhotoClaim(kit);
  let creation: 'pending' | 'attempted' | 'confirmed' = 'pending';
  let passed = false;
  try {
    // The marker also distinguishes simultaneous starts that both see an unused run id.
    const taken = await readOnlySql(
      kit,
      `select 1 from auth.users where raw_app_meta_data->>'${RUN_MARKER}' = $1 or email = $2
       union all select 1 from public.organizations where name = $3 limit 1`,
      [runId, runActorEmail(runId), runOrganizationName(runId)],
    );
    if (taken.length) throw new StagingFailure('Run id already in use.');
    creation = 'attempted';
    const actor = await createActor(scoped, runId);
    creation = 'confirmed';
    kit.log('actor created', { actor: actor.id });
    await journey(actor);
    passed = true;
  } catch (error) {
    // -- A failed journey exits nonzero after cleanup.
    kit.log('photo-link failed', { reason: failureLine(kit, error) });
  } finally {
    if (creation !== 'pending') {
      if (creation === 'attempted')
        kit.log('possible actor left on staging', {
          run: runId,
          actor: scoped.photoClaim.actorId ?? 'unknown',
        });
      passed = (await cleanUp(scoped, runId)) && passed;
    }
  }
  kit.log('photo-link', { run: runId, result: passed ? 'passed' : 'failed' });
  return passed;
}

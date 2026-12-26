import { VERIFY_ADDRESS_COOKIE } from '@/lib/auth/address-cookies';

/**
 * The screens outside the app shell: sign-in and sign-up, onboarding, the
 * upgrade offer, the invitation error, the unavailable sign-in, the offline
 * fallback, the customer's page behind a photo link and the root not-found page (`StandaloneScreen`), and WerkFlow
 * support's area (`SupportFrame`). Each entry names the session the screen needs
 * and the address the audit opens, because these screens refuse or redirect
 * every other visitor.
 * `standalone-route-inventory.test.ts` fails when a page under `app/` outside
 * the app shell is missing here. The standalone audit
 * (`tests/audit/layout/standalone-screens.spec.ts`) opens each screen at 375
 * and 1280 px in both themes with axe; the acceptance captures and the visual
 * references open them through the same sessions.
 *
 * - `anonymous`: no session.
 * - `newcomer`: a confirmed account without an organization or a subscription.
 * - `subscriber`: a newcomer whose payment the upgrade page simulated.
 * - `prestart`: a member whose access starts later, with an open blocking onboarding task.
 * - `further-checkout`: the Admin of an organization they created, whose
 *   Checkout for a further organization is open and unpaid.
 * - `support`: the synthetic support user the test server's allowlist names
 *   (lib/testing/support-user.ts), a member of no organization.
 */
export type StandaloneSession =
  | 'anonymous'
  | 'newcomer'
  | 'subscriber'
  | 'prestart'
  | 'further-checkout'
  | 'support';

export type StandaloneScreen = {
  /** The page folder under `app/`, or `not-found` for the root not-found page. */
  route: string;
  session: StandaloneSession;
  /**
   * The address the audit opens, query included. A `[reportId]` segment stands
   * for the report the session seeds (tests/audit/support/standalone-sessions.ts).
   */
  path: string;
  /** A cookie the browser carries before it opens the screen, as the step before the screen leaves it. */
  cookie?: { name: string; value: string };
  /**
   * The server does not answer the screen's reachability check, the state the screen shows. The
   * offline page otherwise reloads itself as soon as it reaches the server (app/offline/return-to-app.ts),
   * and that reload aborted the next navigation on a slow machine.
   */
  unreachable?: true;
};

export const STANDALONE_SCREENS = [
  { route: '/login', session: 'anonymous', path: '/login' },
  { route: '/signup', session: 'anonymous', path: '/signup' },
  { route: '/forgot-password', session: 'anonymous', path: '/forgot-password' },
  { route: '/reset-password', session: 'anonymous', path: '/reset-password' },
  {
    route: '/verify',
    session: 'anonymous',
    path: '/verify',
    cookie: { name: VERIFY_ADDRESS_COOKIE, value: 'pruefung@werkflow-golden.test' },
  },
  { route: '/invite-error', session: 'anonymous', path: '/invite-error?error=invite_expired' },
  { route: '/auth/unavailable', session: 'anonymous', path: '/auth/unavailable' },
  { route: '/offline', session: 'anonymous', path: '/offline', unreachable: true },
  // Without a link the page asks for a code. What a link opens needs a token: tests/golden/e20.spec.ts.
  { route: '/fotos', session: 'anonymous', path: '/fotos' },
  { route: '/fotos/datenschutz', session: 'anonymous', path: '/fotos/datenschutz' },
  { route: 'not-found', session: 'anonymous', path: '/diese-seite-gibt-es-nicht' },
  { route: '/onboarding/start', session: 'newcomer', path: '/onboarding/start' },
  { route: '/onboarding/join-organization', session: 'newcomer', path: '/onboarding/join-organization' },
  { route: '/upgrade', session: 'newcomer', path: '/upgrade' },
  { route: '/upgrade/abgebrochen', session: 'further-checkout', path: '/upgrade/abgebrochen' },
  {
    route: '/onboarding/create-organization',
    session: 'subscriber',
    path: '/onboarding/create-organization',
  },
  { route: '/onboarding/meine-aufgaben', session: 'prestart', path: '/onboarding/meine-aufgaben' },
  // Support's queue holds every organization's reports, so its content depends
  // on the whole backend. No test closes a report as a rejected blocker: this
  // filter shows the queue's frame with its empty state, the same in every run.
  { route: '/support', session: 'support', path: '/support?status=abgelehnt&einordnung=blocker' },
  { route: '/support/aufnehmen', session: 'support', path: '/support/aufnehmen' },
  {
    route: '/support/meldungen/[reportId]',
    session: 'support',
    path: '/support/meldungen/[reportId]',
  },
] as const satisfies readonly StandaloneScreen[];

export type StandaloneRoute = (typeof STANDALONE_SCREENS)[number]['route'];

/** Pages outside the app shell that only redirect and never render a screen. */
export const STANDALONE_REDIRECTS = [{ route: '/', destination: '/login' }] as const;

/** The inventory entry of a standalone route. */
export function standaloneScreen(route: StandaloneRoute): StandaloneScreen {
  const screen = STANDALONE_SCREENS.find((entry) => entry.route === route);
  if (!screen) throw new Error(`No standalone screen ${route}.`);
  return screen;
}

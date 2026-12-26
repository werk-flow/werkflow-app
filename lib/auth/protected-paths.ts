// Every folder under app/(app) plus the authenticated areas outside it.
// lib/security/proxy-prefixes.test.ts fails when a shipped route area is
// missing here or from the matcher in proxy.ts (SI-012). The proxy only routes;
// app/(app)/layout.tsx and each action re-check identity.
const PROTECTED_PREFIXES = [
  '/dashboard',
  '/kalender',
  '/zeiterfassung',
  '/mitarbeiter',
  '/kunden',
  '/anfragen',
  '/auftraege',
  '/arbeitsvorlagen',
  '/aufgaben',
  '/qualifikationen',
  '/service',
  '/dokumente',
  '/inventar',
  '/angebote',
  '/rechnungen',
  '/einstellungen',
  '/meldungen',
  '/support',
  '/onboarding',
  '/upgrade',
  '/kennzahlen',
  '/ki',
  '/automationen',
];

/** Whether the path lies in an authenticated area: what needs a session, and where a sign-in may return to. */
export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

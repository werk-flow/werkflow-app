import type { NextConfig } from 'next';

const buildId = process.env.WERKFLOW_BUILD_ID;

// File bytes never travel through Server Actions: uploads go directly from the
// browser to object storage via signed URLs (docs/decisions/0001-infrastructure-stack.md),
// so the default Server Action body-size limit stays in place.
import { buildContentSecurityPolicy, buildReportOnlyContentSecurityPolicy } from './lib/security/csp-report';
import { collectUiStringCatalog } from './lib/problem-reports/screenshot/extract-ui-strings';
import { serviceWorkerScript } from './lib/offline/service-worker-script';
import { REACT_COMPILER_OPTIONS } from './lib/react-compiler';
import {
  listKnownWholesalers,
  offersWholesalerPrices,
  wholesalerNeedsPassword,
} from './lib/wholesaler-access/known-wholesalers';

type HeaderEnvironment = Readonly<Record<string, string | undefined>>;

/**
 * Browser hardening headers on every response (SI-020). The enforced and the
 * report-only Content-Security-Policy are built from the environment;
 * lib/security/csp-report.ts proves each directive and explains the nonce gap.
 *
 * HSTS with includeSubDomains is sent by the production deployment only, which
 * Vercel marks with VERCEL_ENV=production. NODE_ENV cannot tell it apart:
 * previews and the local production build used by the test server set
 * NODE_ENV=production too. Browsers ignore HSTS over plain http, but a preview
 * domain is not ours to pin with includeSubDomains, and Vercel already sends
 * its own HSTS on its domains.
 */
export function buildSecurityHeaders(env: HeaderEnvironment): Array<{ key: string; value: string }> {
  return [
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Content-Security-Policy', value: buildContentSecurityPolicy(env) },
    { key: 'Content-Security-Policy-Report-Only', value: buildReportOnlyContentSecurityPolicy(env) },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
    ...(env.VERCEL_ENV === 'production'
      ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]
      : []),
  ];
}

/**
 * Every path but the IDS Connect launch `/api/ids/shop`, which answers with its
 * own policy and hardening headers (lib/ids/launch-page.ts): the app-wide
 * `form-action 'self'` would block its post to the wholesaler's shop
 * (buildIdsLaunchContentSecurityPolicy in lib/security/csp-report.ts).
 * @internal
 */
export const APP_HEADER_SOURCE = '/:path((?!api/ids/shop$).*)';

/**
 * Header sources match a path in any letter case, routes only in their own, so
 * `/api/ids/SHOP` skips the app headers above yet finds no route, and its
 * not-found page would go out without them. Every casing goes to the launch
 * route, which sets its own headers. @internal
 */
export const LAUNCH_PATH_REWRITE = { source: '/api/ids/shop', destination: '/api/ids/shop' };

/** The headers of the launch path the page does not set itself. @internal */
export function buildLaunchPathHeaders(env: HeaderEnvironment): Array<{ key: string; value: string }> {
  return buildSecurityHeaders(env).filter(
    ({ key }) => key === 'Permissions-Policy' || key === 'Strict-Transport-Security',
  );
}

/**
 * What this deployment offers, inlined for loading screens: they are prerendered
 * and also run in the browser, where the wholesaler list must not go. Build and
 * server see the same VERCEL_ENV, so a loading screen and its page agree.
 * @internal
 */
export function buildDeploymentFacts(
  env: HeaderEnvironment,
): Record<'WERKFLOW_WHOLESALER_PRICES' | 'WERKFLOW_WHOLESALER_PASSWORD_FIELDS', string> {
  return {
    WERKFLOW_WHOLESALER_PRICES: offersWholesalerPrices(env) ? 'offered' : '',
    // One character per wholesaler the „Großhändler“ settings show, never which: '1' where its
    // form asks for a password, '0' where it does not.
    WERKFLOW_WHOLESALER_PASSWORD_FIELDS: listKnownWholesalers(env)
      .map((wholesaler) => (wholesalerNeedsPassword(wholesaler) ? '1' : '0'))
      .join(''),
  };
}

const nextConfig = (phase: string): NextConfig => ({
  experimental: {
    turbopackChunking: {
      // All sizes here count minified code, which Turbopack measures since Next 16.5 (a module's size is
      // rounded down to its top three bits). Next scales only its own defaults to that unit, never a
      // value set here, so a value taken over from an older Next is divided by 2.5.
      // Turbopack pools a route's chunk candidates below minChunkSize (default 20,000) and merges
      // them. A merged candidate past the threshold takes only partners that load on every page
      // it loads on, so at the default a page's own modules left a lazy dialog's 250-byte loader
      // as one more request the moment they grew (lab.admin.settings-open). Check every lab group
      // before changing it.
      minChunkSize: 28_000,
      // A higher threshold also merges pieces one page already loaded with pieces the next
      // route needs, so a prefetch fetched them again (lab.admin.tasks-open). Component chunks
      // let the runtime fetch only the parts of a merged chunk it has not cached.
      // Never combine this with a Next version whose runtime keeps a failed load (16.4 did): code that
      // failed once without signal then never loads again on that page, a kept clock-in's sending code
      // included. The offline-shell test "code that failed to load without signal" proves each version.
      generateComponentChunks: true,
      // Every component is one more chunk path in each RSC payload that names its module; at the
      // default 8,000 those paths outgrew the route payload ceilings (lab.office.customer-find,
      // lab.admin.settings-open). Too high a value leaves a merged chunk without components, and the
      // browser then loads again what it already has.
      minComponentChunkSize: 16_000,
    },
    // Turbopack's build cache sometimes reuses an older compile of app/globals.css
    // (lib/build/stylesheet-drift.ts). The local build checks for that and rebuilds cold;
    // a hosted build compiles cold every time, so it cannot ship a stale sheet.
    ...(process.env.VERCEL === '1' ? { turbopackFileSystemCacheForBuild: false } : {}),
  },
  env: {
    // The screenshot redraw's UI string catalog, extracted from the source at every
    // dev and build start and inlined only into the redraw's lazy chunk
    // (docs/technical/problem-report-scrubbing.md).
    WERKFLOW_UI_STRING_CATALOG: JSON.stringify(collectUiStringCatalog(__dirname)),
    // The service worker with this build's shell version, inlined only into
    // app/sw.js/route.ts (docs/decisions/0010-offline-field-sync-contract.md).
    WERKFLOW_SERVICE_WORKER: serviceWorkerScript(__dirname, phase, process.env),
    ...buildDeploymentFacts(process.env),
  },
  // Server Actions can run from any page; keep their app-root assets in every function bundle.
  outputFileTracingIncludes: {
    '/**': [
      './lib/document-rendering/fonts/*.ttf',
      './lib/document-rendering/color/*.icc',
      './lib/invoicing/rules/en16931-cii.sef.json.gz',
    ],
  },
  // saxon-js recognizes an XML node by a class it keeps in a global, so a second copy in one process
  // blinds the first: every later check of the first copy returns no report. Bundled, the pages and the
  // route handlers each carry a copy; required from node_modules, they share one
  // (lib/conventions/document-file-tracing.test.mjs).
  serverExternalPackages: ['saxon-js'],
  // The workspace packages ship TypeScript source, never a build (docs/technical/code-quality.md, "Packages").
  transpilePackages: [
    '@werkflow/contracts',
    '@werkflow/database-types',
    '@werkflow/domain',
    '@werkflow/copy',
  ],
  cacheComponents: true,
  // The React Compiler memoizes the WerkFlow KI chat's components, which declare 'use memo'.
  reactCompiler: REACT_COMPILER_OPTIONS,
  // Keeps the prefetch behaviour the lab references measured (Next 16.4 warns
  // while this is unset). Partial Prefetching changes what every <Link> and
  // row-intent prefetch downloads, so adopting it is its own measured change.
  partialPrefetching: false,
  // `next dev` would otherwise append its own block to the repository's
  // AGENTS.md on every start and dirty the tree (found 2026-09-18, P1-24a).
  agentRules: false,
  rewrites: async () => ({ beforeFiles: [LAUNCH_PATH_REWRITE], afterFiles: [], fallback: [] }),
  headers: async () => [
    { source: APP_HEADER_SOURCE, headers: buildSecurityHeaders(process.env) },
    { source: '/api/ids/shop', headers: buildLaunchPathHeaders(process.env) },
    // Persist only an opaque build ID in Next's route manifest. The private receipt
    // stays on disk; preflight uses this response header to identify the running build.
    ...(buildId ? [{ source: '/login', headers: [{ key: 'x-werkflow-build', value: buildId }] }] : []),
  ],
  ...(buildId ? { generateBuildId: () => buildId } : {}),
});

export default nextConfig;

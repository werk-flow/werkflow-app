import type { KnipConfig } from 'knip';

// Unused files, exports and dependencies fail `bun run unused:check`
// (static:unused, pre-Wave-3 step 2, 2026-09-14). Step 3 removed about 140
// dead exports and seven dead files by hand; this gate keeps that state.
//
// `unused:check` runs knip twice. The first pass reads the whole graph, unit
// tests included. The second pass, `bun run unused:production`
// (`knip --production`), drops the unit tests and their fixtures as
// consumers, so an export that only a unit test imports is reported as dead.
// A deliberate test seam carries `@internal` in its JSDoc, which knip skips
// in production mode; lib/conventions/test-only-exports.test.ts lists every
// seam with its reason. A trailing `!` marks a production entry or project
// file.
const production = process.argv.includes('--production');

// The tooling (harness, docs and convention checks, lint rules, scripts and
// browser tests) consumes product exports in both passes; its own unused
// exports are the first pass's business.
const TOOLING = [
  'lib/testing/**',
  'packages/domain/src/fixtures/**',
  'lib/docs/**',
  'lib/conventions/**',
  'lib/ui/{action-prechecks,dialog-discovery,role-prechecks}.ts',
  'lib/security/supabase-project-checks.ts',
  // Only the production inspector and staging Auth sync use this.
  'lib/security/production-inspection.ts',
  // Read by scripts/prod-watch.ts only, which .github/workflows/prod-watch.yml runs.
  'lib/production-watch/**',
  // The demo seeder's own helper. CI's SQL job runs the seeder, so the GitHub
  // Actions plugin turns it into an entry without the production mark.
  'lib/security/demo-member-password.ts',
  // Read by scripts/ci/native-{change,fingerprint}.ts only, which the GitHub Actions plugin treats the same way.
  'lib/mobile/{fingerprint-diff,native-change,native-change-label}.ts',
  // Read by next.config.ts and the component contracts' bundle (tests/ui-contracts/run.ts) only.
  'lib/react-compiler.ts',
  'eslint-rules/**',
  'scripts/**',
  'tests/**',
  // Run by the device jobs and by hand (docs/technical/architecture.md, "Run the app on a device").
  'apps/mobile/e2e/**',
  // Two made-up people and a phone in memory, for the tests of the app's session and client.
  'apps/mobile/src/session/fixtures.ts',
  // A phone's database in memory, for the tests of the app's store.
  'apps/mobile/src/store/fixtures.ts',
  // The app with a scripted server, for the tests of its outbox.
  'apps/mobile/src/outbox/fixtures.ts',
  // Samples of stored records and pictures, for the tests that pin them.
  'apps/mobile/src/**/*.fixture.ts',
  // The app with a server that keeps uploads, for the tests of its photos and its operations.
  'apps/mobile/src/photos/fixtures.ts',
  // The app with a server that books material, for the tests of its bookings.
  'apps/mobile/src/material/fixtures.ts',
  // The server's answer to a read of the clock, for the tests of the app's clock.
  'apps/mobile/src/clock/fixtures.ts',
  // The server's answer to a read of own time, for the tests of the app's own time.
  'apps/mobile/src/own-time/fixtures.ts',
  // The unit tests' visit reports.
  'apps/mobile/src/visit-outcome/fixtures.ts',
  // Text host for mounted phone screens.
  'apps/mobile/src/components/fixtures.ts',
  // A report preview and test drawing for the decision store.
  'apps/mobile/src/customer-decisions/fixtures.ts',
];

const config: KnipConfig = {
  workspaces: {
    // The web app at the root.
    '.': {
      // The Next.js plugin supplies app/** routes and layouts as entries; the
      // entries below are the runners Next does not see.
      entry: [
        'lib/**/*.test.{ts,tsx,mjs}',
        // Spawned by path from unit tests and the runner, never imported.
        'lib/testing/runner/file-lock-worker.ts!',
        // Loaded with node --import by the local test server (scripts/test-server.ts).
        'lib/testing/runner/gateway-client-preload.mjs!',
        'lib/testing/fixtures/*.{ts,tsx}',
        'scripts/*.ts!',
        'scripts/migration/*.ts!',
        // The review-finding collector, run by the mistake-mining skill.
        'scripts/review-mining/*.ts!',
        // The staging journeys and their cleanup, run by package scripts (scripts/staging/kit.ts).
        'scripts/staging/{smoke,invoice,photo-link,cleanup}.ts!',
        // MCP servers Claude Code and Codex start by path (docs/technical/machine-setup.md, step 4).
        'scripts/mcp/*.ts!',
        // Run by .github/scripts/main-full-run.sh.
        'scripts/ci/full-run.ts!',
        // Run by .github/scripts/staging-budget.sh.
        'scripts/ci/vercel-budget.ts!',
        // Run by scripts/ci/job.ts for a text-only diff.
        'scripts/ci/text-tests.ts!',
        // Run by hand to queue a PR (docs/technical/coderabbit.md, the merge gate).
        'scripts/ci/queue-pr.ts!',
        // Run on a Boat machine by scripts/boat/remote-verify.sh, or by package scripts.
        'scripts/boat/*.ts!',
        // Agent hooks run by path from the agent settings.
        '.claude/hooks/*.ts!',
        'playwright.audit.config.ts!',
        'playwright.canary.config.ts!',
        'tests/golden/global-setup.ts!',
        'tests/golden/global-teardown.ts!',
        'tests/golden/support/discovery-reporter.ts!',
        'tests/**/*.spec.ts!',
        // Loaded by directory from tests/audit/support/acceptance-sets.ts, never imported.
        'tests/audit/support/acceptance-sets/*.ts!',
        'tests/ui-contracts/fixture.tsx!',
        'tests/ui-contracts/marker-page.tsx!',
        'tests/ui-contracts/next-queue.tsx!',
        'tests/ui-contracts/playwright.config.ts!',
        // Substituted for product modules by the component-contract bundler.
        'tests/ui-contracts/*boundar*.{ts,tsx}!',
        // The Leistung price reader (werk-flow/werkflow-planning#379) exists before
        // the offer calculation imports it. Remove this entry with that import.
        'lib/price-catalog/leistung-prices.ts!',
        // Run by path: CI's e-invoice check (scripts/ci/job.ts) and the writer it starts.
        'lib/document-rendering/fixtures/{check,write}-reference-e-invoices.ts',
        // Recompiles the vendored EN 16931 rules (`bun run rules:en16931`); the
        // package script makes it an entry of the first pass only.
        'lib/invoicing/rules/compile.ts!',
      ],
      project: [
        '**/*.{ts,tsx,mjs}!',
        '!lib/**/*.test.{ts,tsx,mjs}!',
        '!lib/testing/fixtures/**!',
        // The invoice core's reference and broken invoices, read by its tests and CI's checkers,
        // and the writer that renders them as PDFs for CI's checkers.
        '!lib/invoicing/fixtures/**!',
        '!lib/document-rendering/fixtures/**!',
      ],
    },
    // A workspace package's entries are its package.json exports. Each one is imported by an app
    // or by another package (docs/technical/code-quality.md, "Packages").
    'packages/*': {
      includeEntryExports: true,
      entry: ['**/*.test.ts'],
      project: ['**/*.ts!', '!**/*.test.ts!'],
    },
  },
  // Deno functions have their own import graph.
  // Expo's fingerprint loads its configuration by name, and Metro takes a module's `.ios` file on the iPhone.
  ignore: ['supabase/functions/**', 'apps/mobile/fingerprint.config.js', 'apps/mobile/modules/**/*.ios.ts'],
  ignoreIssues: {
    // The shadcn registry keeps its full component API (owner decision, CL-D4).
    'components/ui/**': ['exports', 'types', 'duplicates'],
    // Generated types cover every table.
    'packages/database-types/database.types.ts': ['exports', 'types'],
    // A boundary module mirrors the export surface of the module it replaces.
    'tests/ui-contracts/*boundar*.{ts,tsx}': ['exports', 'types'],
    ...(production
      ? Object.fromEntries(TOOLING.map((pattern) => [pattern, ['files', 'exports', 'types', 'duplicates']]))
      : {}),
  },
  // Type-only exports are part of the gate since 2026-09-15 (owner decision, step 2).
  // The pinned Supabase CLI runs through bunx inside scripts/generate-supabase-types.ts;
  // tailwindcss is imported by app/globals.css, which knip does not compile; typescript7's tsc
  // runs behind `bun scripts/heavy.ts --` in the `typecheck` script, where knip reads no binary.
  ignoreDependencies: ['supabase', 'tailwindcss', 'typescript7'],
  // phone-update.yml installs the pinned eas CLI on the publishing runner.
  // util-linux's flock holds the machine-wide heavy slots (lib/testing/runner/heavy-slot.ts);
  // The Android runner's java reads the AAB with bundletool (scripts/ci/phone-binary-check.ts).
  // The Android SDK supplies apkanalyzer for the compiled APK manifest (scripts/ci/phone-apk.ts).
  // T3 Code's CLI wakes the thread of a notified run (lib/testing/notified-run.ts);
  // POSIX mkfifo lets its test wait on the wake itself (lib/testing/notified-run.test.ts);
  // the runner's openssl reads its agent's certificate expiry (scripts/date-lookahead-plan.ts);
  // macOS xattr marks a file the Boat pack must strip (lib/testing/boat/verify-on-boat.test.ts).
  ignoreBinaries: [
    'apkanalyzer',
    'eas',
    'flock',
    'java',
    'jq',
    'mkfifo',
    'openssl',
    'systemd-run',
    't3',
    'xattr',
  ],
};

export default config;

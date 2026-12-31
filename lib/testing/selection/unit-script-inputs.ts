type ScriptModuleTest = { module: string; test: string };

export type ScriptUnitCoverage =
  | { path: string; coveredBy: readonly [ScriptModuleTest, ...ScriptModuleTest[]] }
  | { path: string; tests: readonly [string, ...string[]] };

/** Module tests name the delegation they exercise. Direct tests name the script they exercise. */
export const SCRIPT_UNIT_COVERAGE: readonly ScriptUnitCoverage[] = [
  {
    path: 'scripts/fails-first.ts',
    coveredBy: [{ module: 'lib/testing/fails-first.ts', test: 'lib/testing/fails-first.test.ts' }],
  },
  {
    path: 'scripts/review-mining/collect.ts',
    coveredBy: [
      { module: 'lib/review-mining/collect.ts', test: 'lib/review-mining/collect.test.ts' },
      { module: 'lib/review-mining/github.ts', test: 'lib/review-mining/github.test.ts' },
    ],
  },
  {
    path: 'scripts/agent-access-check.ts',
    coveredBy: [
      { module: 'lib/security/staging-agent-keys.ts', test: 'lib/security/staging-agent-keys.test.ts' },
      { module: 'lib/security/browserbase.ts', test: 'lib/security/browserbase.test.ts' },
      { module: 'lib/security/production-access.ts', test: 'lib/security/production-access.test.ts' },
      { module: 'lib/security/prod-key-file.ts', test: 'lib/security/prod-key-file.test.ts' },
    ],
  },
  {
    path: 'scripts/boat/check-environment.ts',
    coveredBy: [
      {
        module: 'lib/testing/evidence/proof-environment.ts',
        test: 'lib/testing/evidence/proof-environment.test.ts',
      },
    ],
  },
  {
    path: 'scripts/boat/check-tree.ts',
    coveredBy: [
      { module: 'lib/testing/boat/verify-on-boat.ts', test: 'lib/testing/boat/verify-on-boat.test.ts' },
    ],
  },
  {
    path: 'scripts/boat/finished-groups.ts',
    coveredBy: [
      { module: 'lib/testing/boat/finished-groups.ts', test: 'lib/testing/boat/finished-groups.test.ts' },
    ],
  },
  {
    path: 'scripts/boat/machine-speed.ts',
    coveredBy: [
      { module: 'lib/testing/boat/machine-speed.ts', test: 'lib/testing/boat/machine-speed.test.ts' },
    ],
  },
  {
    path: 'scripts/boat/reference-updates.ts',
    coveredBy: [
      { module: 'lib/testing/boat/reference-updates.ts', test: 'lib/testing/boat/reference-updates.test.ts' },
    ],
  },
  { path: 'scripts/boat/remote-verify.sh', tests: ['lib/testing/boat/types-on-boat.test.ts'] },
  { path: 'scripts/boat/wipe-machine.sh', tests: ['lib/testing/boat/run-machine.test.ts'] },
  {
    path: 'scripts/boat/result-files.ts',
    coveredBy: [
      { module: 'lib/testing/boat/result-files.ts', test: 'lib/testing/boat/result-files.test.ts' },
    ],
  },
  {
    path: 'scripts/browserbase.ts',
    coveredBy: [{ module: 'lib/security/browserbase.ts', test: 'lib/security/browserbase.test.ts' }],
  },
  {
    path: 'scripts/calibrate-performance.ts',
    coveredBy: [
      {
        module: 'lib/testing/performance-calibration.ts',
        test: 'lib/testing/performance-calibration.test.ts',
      },
    ],
  },
  {
    path: 'scripts/check-changed.ts',
    coveredBy: [
      { module: 'lib/testing/runner/changed-check.ts', test: 'lib/testing/runner/changed-check.test.ts' },
      {
        module: 'lib/testing/runner/changed-check-run.ts',
        test: 'lib/testing/runner/changed-check-run.test.ts',
      },
    ],
  },
  {
    path: 'scripts/check-dependency-security.ts',
    coveredBy: [
      {
        module: 'lib/testing/publication/dependency-audit.ts',
        test: 'lib/security/dependency-audit.test.ts',
      },
    ],
  },
  {
    path: 'scripts/check-staging-migrations.ts',
    coveredBy: [
      {
        module: 'lib/testing/local-stack/staging-migrations.ts',
        test: 'lib/testing/local-stack/migration-history.test.ts',
      },
    ],
  },
  {
    path: 'scripts/check-docs.ts',
    coveredBy: [
      { module: 'lib/docs/doc-policy.ts', test: 'lib/docs/doc-policy.test.ts' },
      { module: 'lib/docs/doc-index.ts', test: 'lib/docs/doc-index.test.ts' },
      { module: 'lib/docs/doc-links.ts', test: 'lib/docs/doc-links.test.ts' },
      { module: 'lib/docs/workspace-links.ts', test: 'lib/docs/workspace-links.test.ts' },
      { module: 'lib/docs/code-citations.ts', test: 'lib/docs/code-citations.test.ts' },
      { module: 'lib/docs/decision-records.ts', test: 'lib/docs/decision-records.test.ts' },
      { module: 'lib/docs/heading-anchors.ts', test: 'lib/docs/heading-anchors.test.ts' },
      { module: 'lib/docs/inline-code-paths.ts', test: 'lib/docs/inline-code-paths.test.ts' },
      { module: 'lib/docs/living-doc-rules.ts', test: 'lib/docs/living-doc-rules.test.ts' },
      { module: 'lib/docs/skill-mirror.ts', test: 'lib/docs/skill-mirror.test.ts' },
    ],
  },
  { path: 'scripts/check-format.ts', tests: ['lib/testing/selection/check-format-script.test.ts'] },
  {
    path: 'scripts/check-local-advisors.ts',
    coveredBy: [
      {
        module: 'lib/security/supabase-project-checks.ts',
        test: 'lib/security/supabase-project-checks.test.ts',
      },
    ],
  },
  {
    path: 'scripts/check-migration-order.ts',
    coveredBy: [
      {
        module: 'lib/testing/local-stack/migration-order.ts',
        test: 'lib/testing/local-stack/migration-order.test.ts',
      },
    ],
  },
  {
    path: 'scripts/check-staging-security.ts',
    coveredBy: [
      {
        module: 'lib/testing/spec-support/cloud-security.ts',
        test: 'lib/testing/spec-support/cloud-security.test.ts',
      },
    ],
  },
  {
    path: 'scripts/check-supabase-project.ts',
    coveredBy: [
      {
        module: 'lib/security/supabase-project-checks.ts',
        test: 'lib/security/supabase-project-checks.test.ts',
      },
    ],
  },
  {
    path: 'scripts/check-test-coverage.ts',
    coveredBy: [
      { module: 'lib/testing/selection/coverage-map.ts', test: 'lib/testing/selection/coverage-map.test.ts' },
      {
        module: 'lib/testing/selection/selection-coverage.ts',
        test: 'lib/testing/selection/selection-coverage.test.ts',
      },
      { module: 'lib/testing/selection/test-groups.ts', test: 'lib/testing/selection/test-groups.test.ts' },
    ],
  },
  {
    path: 'scripts/ci-cost.ts',
    coveredBy: [{ module: 'lib/testing/ci-cost/summary.ts', test: 'lib/testing/ci-cost/summary.test.ts' }],
  },
  {
    path: 'scripts/compare-screen.ts',
    coveredBy: [
      {
        module: 'lib/testing/drift/screen-comparison.ts',
        test: 'lib/testing/spec-support/drift-comparison.test.ts',
      },
      {
        module: 'lib/testing/drift/compare-run.ts',
        test: 'lib/testing/spec-support/drift-comparison.test.ts',
      },
    ],
  },
  {
    path: 'scripts/date-lookahead-plan.ts',
    coveredBy: [{ module: 'lib/testing/date-lookahead.ts', test: 'lib/testing/date-lookahead.test.ts' }],
  },
  {
    path: 'scripts/dev-server.ts',
    coveredBy: [{ module: 'lib/testing/runner/app-port.ts', test: 'lib/testing/runner/app-port.test.ts' }],
  },
  {
    path: 'scripts/phone-artwork.ts',
    tests: ['lib/mobile/phone-artwork.test.ts'],
  },
  {
    path: 'scripts/mobile-run.ts',
    coveredBy: [
      { module: 'lib/mobile/native-project.ts', test: 'lib/mobile/native-project.test.ts' },
      {
        module: 'lib/testing/runner/workspace-test-lock.ts',
        test: 'lib/testing/runner/workspace-test-lock.test.ts',
      },
    ],
  },
  {
    path: 'scripts/guard-edits-during-verification.ts',
    coveredBy: [
      { module: 'lib/testing/runner/edit-guard.ts', test: 'lib/testing/runner/edit-guard.test.ts' },
    ],
  },
  {
    path: 'scripts/heavy.ts',
    coveredBy: [
      { module: 'lib/testing/runner/heavy-slot.ts', test: 'lib/testing/runner/heavy-slot.test.ts' },
    ],
  },
  {
    path: 'scripts/inspect-production.ts',
    coveredBy: [
      { module: 'lib/security/production-inspection.ts', test: 'lib/security/production-inspection.test.ts' },
      { module: 'lib/security/production-access.ts', test: 'lib/security/production-access.test.ts' },
    ],
  },
  {
    path: 'scripts/install-user-guards.ts',
    coveredBy: [
      { module: 'lib/security/user-guard-install.ts', test: 'lib/security/user-guard-install.test.ts' },
    ],
  },
  {
    path: 'scripts/lab-counts.ts',
    coveredBy: [
      { module: 'lib/testing/lab-counts.ts', test: 'lib/testing/lab-counts.test.ts' },
      { module: 'lib/testing/lab-evidence.ts', test: 'lib/testing/lab-evidence.test.ts' },
      { module: 'lib/testing/lab-reference-file.ts', test: 'lib/testing/lab-reference-file.test.ts' },
    ],
  },
  {
    path: 'scripts/lint.ts',
    coveredBy: [
      { module: 'lib/testing/runner/heavy-command.ts', test: 'lib/testing/runner/heavy-command.test.ts' },
    ],
  },
  {
    path: 'scripts/list-quarantines.ts',
    coveredBy: [{ module: 'lib/testing/quarantines.ts', test: 'lib/conventions/test-hygiene-lint.test.ts' }],
  },
  {
    path: 'scripts/local-stack.ts',
    coveredBy: [
      { module: 'lib/testing/local-stack/stack-sync.ts', test: 'lib/testing/local-stack/stack-sync.test.ts' },
      {
        module: 'lib/testing/local-stack/migration-drift.ts',
        test: 'lib/testing/local-stack/migration-drift.test.ts',
      },
    ],
  },
  {
    path: 'scripts/manage-playwright-runs.ts',
    coveredBy: [
      {
        module: 'lib/testing/skeleton-geometry/comparison.ts',
        test: 'lib/testing/skeleton-geometry/comparison.test.ts',
      },
      { module: 'lib/testing/runs/run-inventory.ts', test: 'lib/testing/runs/run-inventory.test.ts' },
      { module: 'lib/testing/runs/run-retention.ts', test: 'lib/testing/runs/run-retention.test.ts' },
      { module: 'lib/testing/runs/archive-state.ts', test: 'lib/testing/runs/archive-state.test.ts' },
    ],
  },
  {
    path: 'scripts/mcp/supabase-dev.ts',
    tests: ['lib/security/supabase-dev-mcp.test.ts'],
  },
  {
    path: 'scripts/migration/profile-export.ts',
    coveredBy: [
      { module: 'lib/export-profile/profile-export.ts', test: 'lib/export-profile/profile-export.test.ts' },
      { module: 'lib/export-profile/output-safety.ts', test: 'lib/export-profile/output-safety.test.ts' },
    ],
  },
  {
    path: 'scripts/migration/replica-documents.ts',
    coveredBy: [
      {
        module: 'lib/testing/fixtures/document-replica/replica-set.ts',
        test: 'lib/testing/fixtures/document-replica/replica-set.test.ts',
      },
    ],
  },
  {
    path: 'scripts/migration/structure-probe-self-test.ts',
    coveredBy: [{ module: 'lib/document-structure/probe.ts', test: 'lib/document-structure/probe.test.ts' }],
  },
  {
    path: 'scripts/migration/structure-probe.ts',
    coveredBy: [{ module: 'lib/document-structure/probe.ts', test: 'lib/document-structure/probe.test.ts' }],
  },

  { path: 'scripts/ops/create-upload-keys.sh', tests: ['lib/mobile/create-upload-keys.test.ts'] },
  {
    path: 'scripts/phone-production.ts',
    tests: ['lib/security/production-access.test.ts'],
  },
  {
    path: 'scripts/prod-watch.ts',
    coveredBy: [
      { module: 'lib/production-watch/watch.ts', test: 'lib/production-watch/watch.test.ts' },
      { module: 'lib/production-watch/live-io.ts', test: 'lib/production-watch/live-io.test.ts' },
    ],
  },
  {
    path: 'scripts/refresh-group-durations.ts',
    coveredBy: [
      {
        module: 'lib/testing/selection/group-durations.ts',
        test: 'lib/testing/selection/group-durations.test.ts',
      },
    ],
  },
  {
    path: 'scripts/rehearse-recovery.ts',
    coveredBy: [
      {
        module: 'lib/testing/runs/recovery-rehearsal.ts',
        test: 'lib/testing/runs/recovery-rehearsal.test.ts',
      },
    ],
  },
  { path: 'scripts/report-thread.ts', tests: ['lib/problem-reports/report-thread-helper.test.ts'] },
  {
    path: 'scripts/require-installed-dependencies.ts',
    coveredBy: [
      {
        module: 'lib/testing/runner/dependency-stamp.ts',
        test: 'lib/testing/runner/dependency-stamp.test.ts',
      },
    ],
  },
  {
    path: 'scripts/room.ts',
    coveredBy: [
      { module: 'lib/testing/runner/machine-room.ts', test: 'lib/testing/runner/machine-room.test.ts' },
    ],
  },
  {
    path: 'scripts/run-coderabbit-review.ts',
    coveredBy: [
      {
        module: 'lib/testing/publication/coderabbit-review-command.ts',
        test: 'lib/testing/publication/coderabbit-review-command.test.ts',
      },
    ],
  },
  {
    path: 'scripts/run-notified.ts',
    tests: ['lib/testing/notified-run-launch.test.ts', 'lib/testing/notified-run.test.ts'],
  },
  {
    path: 'scripts/run-property-tests.ts',
    coveredBy: [{ module: 'lib/testing/property-runs.ts', test: 'lib/testing/property-runs.test.ts' }],
  },
  {
    path: 'scripts/run-unit-tests.ts',
    coveredBy: [
      {
        module: 'lib/testing/runner/unit-run-watchdog.ts',
        test: 'lib/testing/runner/unit-run-watchdog.test.ts',
      },
      {
        module: 'lib/testing/runner/run-temporary-folder.ts',
        test: 'lib/testing/runner/run-temporary-folder.test.ts',
      },
      {
        module: 'lib/testing/runner/unit-run-weight.ts',
        test: 'lib/testing/runner/unit-run-weight.test.ts',
      },
    ],
  },
  {
    path: 'scripts/setup-worktree.ts',
    coveredBy: [
      { module: 'lib/testing/runner/setup-turn.ts', test: 'lib/testing/runner/setup-turn.test.ts' },
      { module: 'lib/testing/runner/machine-room.ts', test: 'lib/testing/runner/machine-room.test.ts' },
      { module: 'lib/security/prod-key-file.ts', test: 'lib/security/prod-key-file.test.ts' },
    ],
  },
  {
    path: 'scripts/staging/checkout.ts',
    coveredBy: [{ module: 'lib/testing/staging/checkout.ts', test: 'lib/testing/staging/checkout.test.ts' }],
  },
  {
    path: 'scripts/staging/cleanup.ts',
    coveredBy: [{ module: 'lib/testing/staging/runs.ts', test: 'lib/testing/staging/runs.test.ts' }],
  },
  {
    path: 'scripts/staging/invoice.ts',
    coveredBy: [{ module: 'lib/testing/staging/original.ts', test: 'lib/testing/staging/original.test.ts' }],
  },
  {
    path: 'scripts/staging/kit.ts',
    coveredBy: [
      { module: 'lib/testing/staging/boundary.ts', test: 'lib/testing/staging/boundary.test.ts' },
      { module: 'lib/testing/staging/readers.ts', test: 'lib/testing/staging/readers.test.ts' },
      { module: 'lib/testing/staging/route.ts', test: 'lib/testing/staging/route.test.ts' },
    ],
  },
  {
    path: 'scripts/staging/members.ts',
    coveredBy: [{ module: 'lib/testing/staging/runs.ts', test: 'lib/testing/staging/runs.test.ts' }],
  },
  {
    path: 'scripts/staging/onboarding.ts',
    coveredBy: [{ module: 'lib/testing/staging/runs.ts', test: 'lib/testing/staging/runs.test.ts' }],
  },
  {
    path: 'scripts/staging/photo-business.ts',
    coveredBy: [
      { module: 'lib/testing/staging/owner-test.ts', test: 'lib/testing/staging/owner-test.test.ts' },
    ],
  },
  {
    path: 'scripts/staging/photo-link.ts',
    coveredBy: [
      { module: 'lib/testing/staging/photo-link.ts', test: 'lib/testing/staging/photo-link.test.ts' },
    ],
  },
  {
    path: 'scripts/staging/photo-steps.ts',
    coveredBy: [{ module: 'lib/testing/staging/runs.ts', test: 'lib/testing/staging/runs.test.ts' }],
  },
  {
    path: 'scripts/unit-test-preload.ts',
    coveredBy: [
      { module: 'lib/testing/property-runs.ts', test: 'lib/testing/property-runs.test.ts' },
      {
        module: 'lib/testing/runner/unit-run-watchdog.ts',
        test: 'lib/testing/runner/unit-run-watchdog.test.ts',
      },
      {
        module: 'lib/testing/runner/unit-run-weight.ts',
        test: 'lib/testing/runner/unit-run-weight.test.ts',
      },
    ],
  },
  { path: 'scripts/unit-test-timeout.ts', tests: ['lib/testing/runner/workspace-lock-coverage.test.ts'] },
  { path: '.claude/hooks/queue-coordinator.ts', tests: ['lib/testing/runner/queue-coordinator.test.ts'] },
  { path: '.claude/hooks/refuse-account-sign-in.ts', tests: ['lib/security/account-sign-in.test.ts'] },
  { path: '.claude/hooks/refuse-boat-key-reads.ts', tests: ['lib/security/boat-key-access.test.ts'] },
  {
    path: '.claude/hooks/refuse-boat-key-reads-from-windows.sh',
    tests: ['lib/security/user-guard-install.test.ts'],
  },
  {
    path: '.claude/hooks/refuse-child-start-without-room.ts',
    tests: ['lib/testing/runner/child-start.test.ts', 'lib/testing/runner/codex-limit.test.ts'],
  },
  { path: '.claude/hooks/refuse-heavy-commands.ts', tests: ['lib/testing/runner/heavy-command.test.ts'] },
  { path: '.claude/hooks/refuse-pattern-kill.ts', tests: ['lib/testing/runner/pattern-kill.test.ts'] },
  { path: '.claude/hooks/refuse-production-mcp.ts', tests: ['lib/security/production-access.test.ts'] },
  { path: '.claude/hooks/refuse-second-stack.ts', tests: ['lib/testing/runner/second-stack.test.ts'] },
  {
    path: '.claude/hooks/refuse-shared-stack-migration.ts',
    tests: ['lib/testing/local-stack/shared-stack-migration.test.ts'],
  },
  {
    path: '.claude/hooks/refuse-unresolvable-delete.ts',
    tests: ['lib/testing/runner/unresolvable-delete.test.ts'],
  },
  {
    path: '.claude/hooks/refuse-device-without-room.ts',
    coveredBy: [
      { module: 'lib/testing/runner/device-room.ts', test: 'lib/testing/runner/device-room.test.ts' },
    ],
  },
  { path: 'lib/testing/fixtures/fixed-clock.ts', tests: ['lib/testing/ci/job.test.ts'] },
  {
    path: 'scripts/ci/full-run.ts',
    coveredBy: [{ module: 'lib/testing/ci/full-run.ts', test: 'lib/testing/ci/full-run.test.ts' }],
  },
  {
    path: '.github/actions/local-stack/wait-for-edge-runtime.sh',
    tests: ['lib/testing/local-stack/wait-for-edge-runtime.test.ts'],
  },
  {
    path: '.github/actions/local-stack/wait-for-free-ports.sh',
    tests: ['lib/testing/local-stack/wait-for-free-ports.test.ts'],
  },
  {
    path: '.github/actions/playwright/system-packages.sh',
    tests: ['lib/testing/playwright-system-packages.test.ts'],
  },
  { path: '.github/vercel/ignored-build-step.sh', tests: ['lib/testing/vercel-build-step.test.ts'] },
  {
    path: 'scripts/ci/queue-pr.ts',
    tests: ['lib/testing/ci/queue-pr-cli.test.ts'],
  },
  {
    path: 'scripts/ci/vercel-budget.ts',
    coveredBy: [{ module: 'lib/testing/ci/vercel-budget.ts', test: 'lib/testing/ci/vercel-budget.test.ts' }],
  },
  {
    path: 'scripts/ci/text-tests.ts',
    coveredBy: [
      { module: 'lib/testing/runner/changed-check.ts', test: 'lib/testing/runner/changed-check.test.ts' },
    ],
  },
  { path: '.github/scripts/health-check.sh', tests: ['lib/testing/health-check.test.ts'] },
  { path: '.github/scripts/staging-deployed.sh', tests: ['lib/testing/staging-budget.test.ts'] },
  {
    path: '.github/scripts/credential-expiry.py',
    tests: ['lib/testing/credential-expiry-workflow.test.ts'],
  },
  {
    path: '.github/scripts/credential-expiry.tsv',
    tests: ['lib/testing/credential-expiry-workflow.test.ts'],
  },
  {
    path: 'lib/testing/drift/removed-views.json',
    tests: ['lib/testing/publication/shrink-only-lists.test.ts'],
  },
  {
    path: 'lib/testing/runner/gateway-client-preload.mjs',
    tests: ['lib/testing/runner/gateway-client-preload.test.ts'],
  },
  {
    path: 'lib/testing/runner/visual-browser-grayscale.conf',
    tests: ['lib/testing/runner/visual-browser.test.ts'],
  },
];

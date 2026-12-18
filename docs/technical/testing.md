# Verify application changes

[Decision 0007](../decisions/0007-independent-test-groups.md) owns the test model, and [its amendment on browser tests](../decisions/0007-independent-test-groups.md#amendment-2026-10-01-browser-tests-are-a-sanity-check) owns the browser rules. [Decision 0006](../decisions/0006-testing-architecture.md) keeps the local backend and the cloud providers apart.

## How to work

Write each test at its boundary while building the behavior.

### Choose the boundary for a rule

1. A calculation or a pure rule: a unit test beside its module.
2. A permission, grant or history rule: a rolled-back SQL transaction in `supabase/tests/`, a failure message per invariant, NULL-safe comparisons, only its organizations' rows (`lib/conventions/sql-test-assertions.test.ts`).
3. A Server Action's authorization: a boundary fixture on `lib/testing/fixtures/action-boundary-world.ts`.
4. A shared control, pending feedback or a held write: a contract in `tests/ui-contracts/`.
5. A connected outcome across roles or sessions: a step in the slice's golden or audit spec.
6. Map the catalog clause in `lib/testing/selection/coverage-map.json` to the titles of its proving tests (for SQL, the `raise exception` message).
7. Probe a lint rule with `createProbeLinter()` from `eslint-rules/probe-linter.mjs`, never `new ESLint()`.
8. Script secrets: `curl_headers` or `PGPASSWORD`, never arguments (`lib/conventions/script-secrets-off-argv.test.ts`).

Keep assertions valid across equivalent implementations. Prove regression tests fail without the fix: `bun run test:fails-first`. Preserve catalog coverage. An author-rule test opens with `// Rule test:`.

The [unit preload](../../scripts/unit-test-preload.ts) fails a file that leaves a global double installed.

### Property tests

Money, time and date rules get property tests of their spec's invariants.

1. List the module in `lib/testing/property-test-areas/`; write `<module>.property.test.ts` (`lib/conventions/property-tests.test.ts`).
2. Set no seed or run count; nightly `test:properties` draws fresh seeds and logs the replay command. Keep counterexamples in `examples`.
3. Found bugs' counterexamples stay `test.failing` cases, no `fc.assert`, under `// known bug: werk-flow/werkflow-planning#<n> <why>`.

### Write a spec that stands alone

1. Seed each test's preconditions through the helpers in `tests/golden/support/db/`. Drive the claimed operation through the real UI.
2. Take dates from the `businessDate` fixture or `berlinDateAtOffset`. Give every record a test-specific name.
3. Keep a connected workflow inside one test, with named `test.step` stages.
4. Locate controls through the area module under `tests/golden/support/steps/`. It owns copy, structure hooks and key presses; the spec passes data. Act through `steps/interaction.ts` and wait for the exact changed fact.
5. Run `bun run test:unit lib/testing/spec-support` and `bun run lint <spec>`. Run it alone: `bun run test:audit:focused --grep "<title>"` (or `test:golden:focused`) beside `bun run test:server local`, or on Boat under [migration drift](boat-verification.md#focused-runs-on-boat).

### Run checks while you work

1. After each edit, run `bun run test:unit <path>` or `bun run test:ui <spec>`. Heavy groups run committed, or in [the merge queue](boat-budget.md#spend-less).
2. Before pushing, run `bun run check:changed` on changes since the merge base, uncommitted too. After merging `main`, run `bun run test:unit`.
3. `bun run test:plan` shows why each group runs.
4. Once, committed, before `gh pr ready`: `bun run test:verify` ([on Boat](boat-verification.md)).

Unit tests declare files they list or read: `// check:changed scans <globs>` (Tier 2, `lib/testing/runner/repository-listing-guard.ts`).

### Wait for a long run

Start a notified run:

```bash
bun scripts/run-notified.ts --began "[verify] starting " -- bun run test:verify --mode release
```

Use a reachable thread. A systemd user service keeps the supervisor outside the agent's scope when available. Otherwise, a detached launcher does. One wake reports unheard exits after your turn.

- For `--began`, use log text only real work prints. The script returns on that text or with the command's exit code. Exit 75 means work is unproven.
- A lead may end its turn after `began work`. A delegated child stays and polls with the printed command.
- The next notified run resends or prints `UNHEARD RUN` after a failed wake.

### Grow a shrink-only list

CI refuses a new entry or raised ceiling in a `SHRINK_ONLY_LISTS` list (`lib/testing/publication/shrink-only-lists.ts`). Fix the code. For a right exception, open a PR naming added entries and ask the owner for `approved: list growth` (agent context budget: `approved: context growth`). Never add one yourself: it waives the whole PR's growth. Changing one reruns Fast (`list-growth.yml`); if that fails, push a commit.

## When a proof is valid

A proof is a passing result whose fingerprint matches the current inputs; a later failure on the same inputs replaces it. Product code, migrations, generated types and `app/globals.css` are not browser-group inputs: selection covers them, and a selected group needs a pass on the current content of its selecting files. A comment edit keeps a proof.

## How selection works

Change mode compares the tree with the baseline: the latest passing automatic plan, or `HEAD`.

Each browser group has a `changeTrigger` (`lib/testing/selection/change-triggers.ts`):

- **Critical journeys** run for product, migration, dependency and shared test support changes.
- **Lab groups** use the same triggers except shared test support.
- **Permission groups** use their scopes. Auth and dependency changes add `audit:security:account`.
- **Other groups** run nightly and in release mode.
- A spec or support file selects the groups that import it. Registry rows alone (`REGISTRY_ROWS`) select only the runner pilots.
- Captures and layout sweeps can run for changes to their tests or rendered inputs. Wall-clock groups require full runs or `--group`.
- CI always carries the unit suite and selects SQL and component groups by their inputs (`fast-tier.ts`).
- **Selection coverage (Tier 2).** `test:coverage` requires a concrete source trigger and a selecting path per group; fallbacks earn no credit. Scripts need a checked unit mapping or a job input. Exceptions live in `selection-coverage.ts`.
- Groups whose own spec or support changed run first.
- `test:verify` refuses to start while a group it would run has an unclassified latest failure.

### Repair mode

When a browser group last failed or was blocked, a change plan selects them, the groups whose test code changed, and the cheap gates. Their passing report becomes the baseline. A failed group may run again after any source change. Clean its retained world first. [Failures](#failures) owns a repeat on the identical tree.

### Release mode

`bun run test:verify --mode release` selects every group and rejects `--group`. A browser pass is reused only if no product file changed since it ran.

- `audit:lab:*` groups fail on budgets, ceilings and floors in every run, because counts repeat on a loaded machine.
- Other latency deadlines fail in release mode only. Missing or malformed evidence fails in every mode.

After a failed release run, pass every failed group with `--group` before the next release plan. After two consecutive failed release runs, write the diagnosis and a harness hypothesis into `.agent-logs/verification/<report-id>/diagnosis.md` of the latest one first (`lib/testing/publication/release-breaker.ts`).

## CI

`.github/workflows/ci.yml` runs on new PR heads, queue entries and pushes; `Check` is required ([decision 0012](../decisions/0012-pull-requests-ci-and-releases.md#ci)). Jobs: `lib/testing/ci/dag.ts`, `scripts/ci/job.ts`.

- **Tiers.** A PR's run is the fast tier: Fast, SQL and E-invoices, skipped on empty selections. Integration adds Component contracts, browser shards and the [phone app](architecture.md#run-the-app-on-a-device).
- **Selection and cost.** Tier 2: Plan checks each PR against the [measured integration limit](../../lib/testing/selection/ci-cost-limit.json). Above it, require a verified integration input, an unreadable Git diff, an open `ci-alert` reference, or a `CI cost: <reason>` line with the owner's `approved: ci cost` label. `lib/testing/ci/cost-guard.ts` enforces the rule before reuse. Add the reason before the label. CI cost label changes rerun Plan.
- **Reuse and Check.** A push of an integration-tested landing skips jobs; a CI runner's pass stands for its job on an identical tree and base (`lib/testing/ci/reuse.ts`). `Check` fails closed (`lib/testing/ci/check.ts`).
- **Full run and release gate.** A full run (`ci.yml` with `full`) runs [nightly](recovery-and-incidents.md#monitoring), at release, and by day when `bun scripts/ci/full-run.ts due` finds work. `release.yml` ships a commit only after its newest `Full run / Check` passed, or runs one.
- **Date look-ahead.** The [monitoring cadence](recovery-and-incidents.md#monitoring) keeps each date's first and last window check with fewer repeats.
- **Caps.** Target 9,000 job-minutes daily; `lib/testing/ci-caps.test.ts` checks PR cancelling, `max-parallel`, nightly skips, timeouts.
- **Stand-in.** `scripts/ci/run-commit.ts` runs a commit (mirror: `CI_EXECUTOR=mirror`), `scripts/ci/queue.ts` the queue.
- **Queue.** `health.yml`'s weekly `CI queue` job fails on a p90 runner wait over its ceiling (`.github/scripts/ci-queue.sh`).
- **Not in CI.** Wall-clock timing ([only the steps run](performance.md#what-each-instrument-proves)) and the cloud canary stay local release checks. [Staging journeys](../../.claude/skills/staging-journey/SKILL.md) gate nothing.
- **Evidence.** A failed job uploads `.agent-logs/` as `evidence-<job>`: `gh run download <run-id> -n evidence-<job>`.

## Commands

```bash
bun run test:verify --group <ids> --fresh      # run groups even with a proof
bun run test:runs list|classify|cleanup|prune|recover-interrupted|compare-skeletons
bun run test:verify --target cloud             # canary groups against DEV (after env:dev and test:server cloud)
bun run test:diagnostic --grep "<title>" --reuse-run <run-key>   # replay on a retained world
bun run test:diagnostic:audit --fresh-for <run-key>              # the failed group on a fresh world
WERKFLOW_UPDATE_VISUAL_REFERENCES=1 bun run test:audit:focused --grep "@AUDIT-VISUAL rendered references"
bun run test:audit:focused --grep "@ACCEPT <set>"                # acceptance captures
```

| Work | Required evidence |
| --- | --- |
| Slice or application change | The change plan passes, plus the visual review the slice names and the canary when provider behavior changed. |
| Wave end, beta handoff, production release | The release plan and the cloud canary pass on the release tree. |
| Documentation-only change | `bun run docs:check` and any executable contract it touched. |

## How a run executes

A failed static gate, an input edited during the run, an interruption, or a failed changed-spec tier blocks later groups.

Browser groups run against the recorded production build on the checkout's [port](environments.md#work-in-a-worktree). `bun run build` compares its stylesheet with a fresh compile of `app/globals.css` (`scripts/check-stylesheet.ts`): Turbopack's build cache sometimes keeps an older compile, so on a difference it moves that cache to `.next/cache/turbopack-stale`, rebuilds once cold, and fails when the cold build differs too. Groups measuring freshness, readiness or a scenario run alone, even across worktrees. No browser group starts from 23:40 to 00:10 Berlin, as a group fixes its business date at start. The runner waits locally. In CI, `Midnight wait` holds shards a Fast and Browser timeout ahead; a later shard defers itself. Only a group still reaching the window is blocked (harness, `midnight start window`): rerun it.

## Specs

A browser group is one spec file with one disposable organization, a rough check that the [catalog](../product/user-flow-catalog.md) flows work. Its tests share the world.

- World and layout fixture names come from `worldName` (`lib/testing/seed-world-plan.ts`).
- A helper goes into its area module under `tests/golden/support/steps/` or `db/`, or `shared` when two areas need it. Never re-export one module from another.
- To add a group, add `tests/golden/<slice>.spec.ts` or a row in `auditDefinitions` (SQL: `sqlDefinitions`). Declare its scopes, map its flows in `coverage-map.json`, and register its run-day offsets ([integrated-test-state.md](integrated-test-state.md)).

### Spec checklist

Lint (`eslint-rules/test-hygiene-rules.mjs`, unit tests too) and `spec-conventions.test.ts` enforce the locator, wait, timeout, retry, clock, skip and independence rules. Review owns these:

- **Independent.** Each test seeds its own preconditions and passes alone and in any order. A count or "latest row" check covers only the test's own records. A measured test prepares the typical profile through `ensureTypicalProfile`.
- **One proof per behavior.** The golden file holds the journey a user walks, including second-session and live checks. The audit file holds edge cases, denials and role variants. A second browser proof needs a distinct risk or role.
- **Denials below the browser.** Prove a new role or organization denial with an SQL assertion or a boundary fixture. `test-groups.test.ts` refuses a browser denial helper in a group without a permission trigger.
- **Critical journeys.** Changing the critical set, or adding a `ROLE_DENIAL_GROUPS` row, needs the owner ([shrink-only lists](#grow-a-shrink-only-list)).
- **Bounded group.** A group runs about four minutes, setup included. Split a growing file by catalog area.
- **Persisted outcome.** A step submits once, waits on the app's busy signals, and checks both the visible confirmation and the persisted row (`Persisted<Row>`, built only by a reader in `tests/golden/support/db/`).
- **Confirmed records.** An outcome assertion reads through `confirmed`, which skips `data-unconfirmed` content. An absence after a change goes through `expectGone`.
- **Stale premise.** A session whose premise is outdated state calls `freezeLiveUpdates` before it opens the page, or holds that state in an open dialog.
- **No swallowed failure.** A wait that may time out branches through `settledBeforeTimeout`. A real best effort says why: `// best-effort: <reason>`.
- **Quarantine last.** Skip only a diagnosed defect whose fix is an open planning issue. A test needing a host capability (`flock`, an address family) registers only where it exists and names what it left out: no quarantine.

## Deadlines and measured scenarios

The [freshness contract](realtime-and-caching.md) owns the product targets. [Performance](performance.md) owns journeys, lab counts and payload budgets.

- `expectLiveWithin` measures from submission to the new fact in the receiving session, `expectReadyWithin` from opening to usable controls. A slow but correct observation completes its test; the runner judges timing afterwards.
- Scenarios live in `lib/testing/measured-scenarios.ts`, reviewed references in `lib/testing/performance-baselines.json`. A new scenario takes its boundary's budget, a cross-session one the live target.
- Every required scenario has a reference at its measurement and workload digests. Editing measured support files moves every digest.
- To calibrate: pass the measured groups (a scenario without a reference passes only as `comparison: 'calibrating'`; restore `'required'` after the copy). Run `bun scripts/calibrate-performance.ts --runs <up to three run keys> --reason "<review basis>"`. Review the draft under `.agent-logs/performance-calibration/` before you copy it.
- A support-file edit that cannot change what a scenario measures re-keys the references in `lib/testing/performance-reference-carryover.json` with its reason. Any other edit recalibrates.

[Keep accepted screens as visual references](standards-audit.md#keep-accepted-screens-as-visual-references) owns `audit:visual`.

## Failures

1. Read the open `ci-alert` issues first: a failure in a group the pinned `CI alert: main` names is that alert's, not yours.
2. Open the failed browser group's `error-context.md`, screenshot and trace under `.agent-logs/playwright-runs/<run-key>/`. The verification log names the run key; `.agent-logs/test-server/` holds server output. Other groups log to `.agent-logs/verification/<report-id>/`.
3. Find and fix the cause. If the test seems wrong, compare it with the catalog clause and feature spec first. Add prevention at the highest reachable tier of the [enforcement ladder](../decisions/0005-enforcement-ladder.md).
4. Classify: `bun run test:runs classify <run-key> <class> "<cause>" "<prevention>"`. A group without a run key takes its id, or `<group-id>@<report-id>` for one failed attempt.
5. Clean the retained world: `bun run test:runs cleanup <run-key>`.
6. Run `bun run test:verify`: [repair mode](#repair-mode) reruns the failed groups.

Classes:

- **product**: the application breaks its contract.
- **harness**: setup, selection, timing or an assertion of a proven test misrepresents the behavior.
- **environment**: a provider, process, network or host problem prevents a valid observation. Prove the temporary event; a later pass alone is no evidence.
- **authoring**: test code that never passed on its current content fails. Refused for test inputs that passed.
- **accepted-change**: an accepted design made an `audit:visual` reference stale.

Only `environment` allows one retry on unchanged inputs: a browser group's after a passing diagnostic and the cleanup, any other group's at once. The diagnostic replays the failed test on its retained world (`--reuse-run`), or on a fresh one (`--fresh-for`) when the test wrote to it or ran on Boat. A second failure on those inputs needs a change.

A failed preflight or a group held back [without Boat](boat-verification.md#fallback) blocks verification. After a host kill, confirm the lock owner is gone. Then run `bun run test:runs recover-interrupted <run-key> "<observed interruption>"`.

## Recurring traps

Check these first.

- **The shared stack.** `test:verify` names migration drift and [sends cheap plans to Boat](boat-verification.md#how-a-run-picks-boat). If Docker cannot reach the SQL target, the group fails and logs the connection error. Classify that failure as `environment`. Classify a missing object as `environment` only if stack drift explains its absence.
- **Stale fakes.** When a read changes its `select` shape, update every unit-test fake of that table. Embedded relations come back as arrays.
- **The agent's tool killed the run.** A background limit or session end (SIGTERM, exit 137) is `environment`; [start it notified](#wait-for-a-long-run) next time.
- **Host network.** `net::ERR_NETWORK_CHANGED`, or a Realtime socket that reconnects every few seconds, is `environment`. Run no heavy load beside a browser or measured group.
- **Time zone and run day.** CI runs in UTC; a window in process time misses the Berlin window. A fixture on a DST switch or a run-day-dependent week fails on some days. Check the run's business date and reproduce in UTC.
- **Press before hydration.** Server HTML keeps a button disabled; `pressKey` with `into` waits for it.
- **Menus.** A Radix menu opened by mouse can select the item under the pointer on release; open menus through the area module. The row actions menu closes on scroll, and a sideways-overflowing table scrolls on click.
- **Moved reads.** A hold on a Server Action POST never matches once the read moves to `GET /api/background-read`. Move the hold with the read.
- **Mid-animation captures.** Axe and screenshots read mid fade or slide. Wait for the settled state.
- **Unstable order.** A list ordered by random UUID reorders between runs.
- **Long tokens at 375 px.** An email address or generated token is one unbreakable word.
- **Fixture race.** Read-then-insert fixtures race under two workers.
- **Slow machine.** When every measured scenario slows, first replay `HEAD` there.

## Never

- Commit `.only`, or a skip without `// quarantine: werk-flow/werkflow-planning#<n> <why>` above it. Never quarantine a security, SQL or action-boundary test.
- Wait on the clock (a sleep, `waitForTimeout`, a deadline loop). Wait on the fact.
- Set a per-test timeout or a non-zero retry.
- Read an unpinned clock in a test or fixture; pin it (`eslint-rules/test-hygiene-rules.mjs` names how).
- Mint a golden cleanup marker outside the seed module.
- Locate a control in a spec by its copy, a parent hop, a CSS class, an id or an attribute.
- Compare `count()` reads taken once. Poll them together with `expect.poll`.
- Weaken an assertion, or retry until green, a failed CI job included.
- Derive a reference from a failed run.
- Raise a timeout or budget, or rewrite a visual reference, to pass a run.
- Treat a review score or old report as acceptance.
- Edit a proof input, reset or stop the local stack, or run a raw `next build` while a test operation holds the workspace lock.
- Add a package script that builds or tests outside the workspace lock, or changes the shared stack's schema outside its exclusive lock.
- Set a duration assertion outside a [measured scenario](#deadlines-and-measured-scenarios). Make a slow test cheaper.

## Verify your work

`bun run test:verify` passes when every selected group passed. Record the Tier 3 answers (clause proof, failure class, finding dispositions) in the PR.

# 0007: Independent test groups and behavior coverage

- **Status:** accepted (2026-09-06) — the 2026-10-01 amendment supersedes the selection, qualification, retry, and campaign-gate rules for browser groups; the 2026-10-02 amendment removes the slice budget and the chained tests
- **Date:** 2026-09-06
- **Owner:** Product owner, approved in the testing-system redesign task
- **Affects:** Test allocation, slice acceptance, release verification, failure recovery, and the three enforcement tiers
- **Supersedes:** The execution and acceptance policy in [decision 0006](0006-testing-architecture.md). The local application backend and cloud-canary separation remain.

## Reason for the change

Requiring complete accumulated browser batteries after every slice made unrelated failures repeatedly block feature delivery. Shared working files and implicit fixture dependencies also prevented independent execution. A global candidate change invalidated useful evidence without determining whether its tested behavior could change.

The preceding hardening review fixed concrete defects but did not resolve those structural costs. Its qualified closure remains historical evidence, not a new acceptance standard.

## Decision

Preserve every supported flow and observable clause in the [user-flow catalog](../product/user-flow-catalog.md). Allocate each assertion to the least expensive layer that proves the real contract: domain code, database, component browser, application browser, or live-provider check. Keep multiple layers when they prove different boundaries. Remove duplicate browser execution only after identifying the retained evidence.

`lib/testing/selection/coverage-map.json` owns the mapping from flows to evidence. Its validator checks catalog identities and hashes, reference validity, and executable group ownership. A reviewer checks that the assertions prove the complete behavior. A title, file reference, or copied catalog identifier is insufficient.

`lib/testing/selection/test-groups.ts` owns executable groups, source scopes, producer prerequisites, and isolation requirements. Each application browser group owns its disposable data, role sessions, checkpoints, and output files. Separate groups do not inherit mutable state. New and rewritten scenarios prepare their own prerequisites. A connected business journey stays inside one test with steps. Legacy ordered stages and producer preconditions remain migration debt until their setup is replaced.

Normal change acceptance uses the complete selected change plan. Until 2026-10-01, selection combined domain relationships, imported code dependencies, shared inputs, and test definitions, and unknown ownership selected broadly. The 2026-10-01 amendment replaced that rule with declared scopes and a small core set.

Release and wave acceptance use all local audit and independent Golden groups, domain and mechanism units, component browser checks, SQL checks, static checks, and the cloud canary. The September 30 amendment below removed the former integrated Golden journey. Full cloud application batteries are no longer routine wave gates. Additional provider-specific cloud checks require a named risk and scope.

## Evidence qualification

Each result records the selected group, relevant input fingerprint, environment identity, execution times, result, and underlying run evidence. Input additions and deletions count. A group remains reusable only when its fingerprint inputs match. A later failure for those inputs invalidates an earlier pass. Since 2026-10-01 a browser group's fingerprint covers its test code, the dependency manifests, and the environment, not product code.

Independent passing groups may accumulate across separate executions on qualifying inputs. Keep a connected business transaction inside one test with named steps; do not depend on another file's mutations. Diagnostic reuse of a failed world's records cannot qualify as fresh acceptance proof.

The default change plan and the complete release plan define their scopes. Explicit `--group` selection proves only the named subset. It must not be presented as a complete automatic plan or release acceptance. The reviewed bounded follow-up of 2026-09-30 was removed on 2026-10-01. The practical commands and evidence paths live in [testing.md](../technical/testing.md).

Application build identity remains independently verified. A test-input change need not force a new app build. An application or backend-environment change must not use a stale build. Digests identify inputs without storing secrets; they do not replace migration-replay evidence or provider checks.

Amendment 2026-09-14 (pre-Wave-3 step 1): the environment identity of a proof is the backend identity, with the local stack's private address replaced by a token, so a WSL restart is not an environment change; the build receipt keeps the raw digest. Code inputs are compared by their comment-free token stream. Tooling no test executes is not an input, and each suite's configuration is owned by the kind that loads it. A release plan after a failed release report requires a later passing result for every failed group on the current inputs, and a third consecutive release attempt requires a written diagnosis in the incident log. Mechanisms and evidence: [testing.md](../technical/testing.md).

Amendment 2026-09-18 (pre-Wave-3 step 5): the environment-recovery retry compares the retained diagnostic with the failed run by the served build id and the target, no longer by the repository-wide candidate hash. The build id already proves the application unchanged (the preflight refuses a server whose receipt no longer matches), and the retry check proves the group's own inputs unchanged; the candidate hash also changed on a harness edit outside the group, which made a correct diagnostic stop counting after such an edit. Mechanism: `lib/testing/runner/group-recovery.ts`.

## Failure and responsiveness rules

A failed group retains its evidence and owned world. Unrelated groups continue where the environment is valid. A test that depends on a failed producer fails at once on its chained precondition; the rest of its file still runs, so one run shows every failure the file holds (amendment of 2026-09-25). Setup and teardown must never sweep unrelated groups' records.

An unchanged failed group cannot be retried as acceptance until its cause is addressed. Since 2026-10-01, unchanged means that no source file changed since the failure. One environment-recovery retry is allowed after classification, a later matching retained diagnostic pass on the same served build and target (amendment 2026-09-18), and owned-world cleanup. Two same-input failures remain blocked. Amendment 2026-10-03: a static, unit, SQL or component group has no browser run, so its environment failure is recovered by a recorded diagnosis of the attempt under the same limits; a reference update run is no attempt and certifies nothing. A preflight failure with no run or world is blocked verification and can be retried after environment repair without fabricating business evidence. Investigate the smallest relevant failure, classify it from evidence, add prevention, and rerun the affected group. Unexplained repetition stays blocked. Do not manufacture progress through complete-battery reruns, timeout increases, or repeated budget extensions. Preserve cumulative campaign cost and historical failures.

Correctness, responsiveness, and environment validity are separate conclusions. The cross-session two-second target is an enforced acceptance deadline. Eventual visibility inside a longer emergency wait is not sufficient. Amendment 2026-09-14: a single sample over the target but inside the approved combined tolerance (25% or 250 ms) is recorded, not failed; beyond it the group fails. Harness helpers qualify groups through real imports, and a recorded pass stays valid while every current input of the group is unchanged in content (see [testing.md](../technical/testing.md)). Readiness checks start when the user opens the relevant UI, before loading completes. A demonstrated invalid environment prevents acceptance rather than converting a slow result to green.

Retained diagnostics and cleanup validate exact backend and world ownership. Resolve retained worlds before release closure. A missing archive is unresolved ownership, not successful cleanup.

## Three-tier ownership

- Tier 1 prevents shared-state collisions and repeated writes through owned data and shared APIs.
- Tier 2 enforces coverage identity, selected prerequisites, input-qualified results, selector conventions, locks, and deadlines.
- Tier 3 reviews assertion meaning, impact ownership, visual evidence, and cause classification. Automate these judgments only when the mechanism can prove the claim.

The [enforcement ladder](0005-enforcement-ladder.md) remains the governing principle. Agent guidance routes to one current testing entry rather than repeating an entire acceptance ladder in every skill.

## Host and rollout limits

No new Linux machine or test infrastructure is part of this decision. The verification command holds the shared workspace lock for its whole run; two verification commands never overlap. Concurrency inside one run is governed by the amendment below.

The implementation plan owned the 2026-09 rollout. Acceptance of this policy is not a claim of a fixed speedup, a zero-flake guarantee, a security certification or a production release.

## Amendment 2026-09-25: the execution model

The P1-24a campaign (2026-09-23 to 2026-09-24) cost fourteen hours of verification and thirty-five browser failures for six product defects, with the account in the incident log. The cost came from the execution model, which no earlier repair had touched: every group repeated the preflight, two Playwright discoveries and two archive scans (about a minute per group); two support monoliths of nine thousand lines made every helper edit rerun every browser group; every spec ran in serial mode and revealed one failure per run; per-user preferences persisted between the tests of a file; and a lagging local Realtime service was diagnosed after the fact, never before a measurement. The owner ruled that the model changes, not the guidance.

Decided, implemented the same day:

- The shared work of a browser run happens once per verification run and reaches every group through a prepared plan; a group runner starts Playwright directly. Blocking narrows to a failed static gate, an input drift or an interruption.
- Independent browser groups may run on N workers (`--jobs`, default 1); groups with freshness, readiness or measured scenarios always run alone. The default follows the workstation measurement of 2026-09-25 (two workers on six golden groups: 11 percent faster, each overlapping group about 70 percent slower on the one shared server; three workers on five groups: about 20 percent). The measurement, not the option, is what a future machine changes.
- Browser support is split into domain modules under `tests/golden/support/steps/` and `db/`; a helper edit reruns the groups of its area.
- Specs run their tests in file order and continue after a failure; a dependent test guards its producer with a chained precondition and fails fast. Serial mode and `maxFailures` are gone; a convention test refuses serial short-circuiting in a spec (the broader configure ban was removed on 2026-09-28) and the browser-server contract test pins one worker, no retries and no failure cap in the configs.
- Every test starts without persisted per-user UI preferences (an automatic fixture), and the calendar saves a discrete preference at once.
- A Realtime readiness probe runs before every timing-sensitive group and restarts the service once when it lags.
- Every verification run and `bun run test:campaign` report the campaign's cost since the last commit against a budget of 240 minutes or eight harness failures; past the budget, the slice does not close until the harness changed as a mechanism ([protocol](../plans/phase-1/protocol.md#campaign-budget)).

Mechanisms and commands: [testing.md](../technical/testing.md).

## Alternatives considered

A complete rewrite would discard useful business assertions and incident knowledge without proving a better allocation. Preserve those assets while replacing their execution and acceptance rules.

Replacing routine scripted runs with an agent clicking every workflow would add variable interpretation and model cost. Keep scripts for repeated checks and use agent exploration for discovery or focused investigation.

Keeping all browser checks sequential in one world preserves accidental dependencies and makes one failure block unrelated evidence. Keep ordered execution only where the business journey requires it.

## Amendment 2026-09-25: relevant campaign repairs and complete report ownership

The owner requested repair of the two runner defects and the campaign gate policy after the post-P1-24a review. A campaign still stops after two non-product browser attempts. The repair now belongs to each unresolved group: a changed reachable test/runner input or the existing qualified retained environment recovery, not an arbitrary edit anywhere in a broad directory. Spec repairs count. A later failure requires a new repair. Historical failures and elapsed cost remain recorded, and group retry guards remain independent.

Every post-publication setup and execution path now shares terminal report ownership, including failure before a browser manifest exists. Such missing observations remain blocked verification, not fabricated failed business tests. The timing registry explicitly owns Plantafel freshness, and AST inspection recognizes imported timing-call aliases and namespace calls. Exact behavior and limits live in [testing.md](../technical/testing.md); repair evidence lives in the [incident log](../technical/test-incident-log.md).


## Amendment 2026-09-30: risk selection and one world per group

The owner authorized replacing costly testing assumptions before Wave 3. Selection now distinguishes application risk, spec execution dependencies, orchestration pilots and shared visual checks. Qualification remains content- and environment-based; selecting less does not relax the validity of reused evidence. The 2026-10-01 amendment replaced these categories. The current table lives in [testing.md](../technical/testing.md#how-selection-works).

Release uses the same independent Golden groups as change verification. The integrated Golden group is removed. An audit process owns one file and one world until the parent qualifies it; multi-file work goes through the verifier. The audit fixture no longer deletes and replaces worlds between files. Browser preparation starts only after earlier static gates pass. Fresh pilots are mandatory when the registered orchestration changes, even if their earlier product evidence is reusable.

Legacy within-file scenario dependencies are not approved patterns. Preserve their assertions while replacing setup with owned fixtures or a single connected business transaction. Removing annotations alone is not migration. Full catalog coverage remains required, but two historical browser journeys are not required when one cheaper boundary proves the same invariant.

## Amendment 2026-10-01: browser tests are a sanity check

The owner decided this on 2026-10-01 and authorized the change to the testing rules and to this record.

Measured before the change: 69 percent of product files were inputs of all 54 browser groups, because a group's fingerprint included the import closure of every shared file that no group owned. 261 of 677 single-file edits selected all 54 groups. About 74 percent of the browser results that did not pass were harness, environment, or timing failures, not product defects.

Decided:

- Browser tests are a rough check that the catalog's user flows and the golden journeys work. They are not a proof for every import edge.
- A browser group's fingerprint covers its spec, the test support the spec imports, the runner files for the two pilots, `package.json`, `bun.lock`, and the environment digest. Product code, migrations, generated types, and `app/globals.css` are no longer fingerprint inputs of browser groups. Unit, component, SQL, and static groups keep their input rules.
- In change mode a changed product file selects the browser groups whose declared scope owns its folder. A product file that no scope owns selects a small core set from one table: `golden:gg-00`, plus `audit:layout` for shared controls and tokens, plus `audit:security:account` for the authentication boundary. A selected group needs a pass that ran on the current content of the files that selected it.
- When a browser group failed or was blocked, the next change plan selects exactly those groups and the cheap gates. When they pass, the repair is verified. Other groups that share the changed code do not run again. A failed group may run again after any source change.
- Release mode still runs every group. It is the gate for a wave end and a production release. The `audit:performance:*` groups and all latency deadlines run and fail in release mode only. In change mode the runner records timing verdicts without failing the group. Deadlines measured on the development laptop do not block ordinary change verification.
- One gate precedes publication: the tracked `pre-push` hook requires a passing automatic verification report and a completed CodeRabbit review on the pushed tree. The owner can override with a logged reason.

Superseded: the rule that unknown or deleted inputs select every group, the import-graph qualification of browser groups from the 2026-09-14 and 2026-09-30 amendments, the reviewed bounded follow-up of 2026-09-30, the retry block on unchanged group fingerprints for browser groups, and the campaign gate of 2026-09-25 that refused execution until a relevant harness file changed. The campaign line stays as information. The slice budget in the [protocol](../plans/phase-1/protocol.md#campaign-budget) remains a closure rule and no longer blocks a run.

Known limit, accepted by the owner: a change can break a feature whose scope does not own the changed folder, and a repair can affect groups that are not rerun. Release mode is where those defects surface. Rules and commands: [testing.md](../technical/testing.md).

## Amendment 2026-10-02: no slice budget and no chained tests

This amendment corrects two statements above. It records changes that already landed.

- **The slice budget is gone.** The owner revoked the 240-minute and eight-failure bounds on 2026-10-01 ([protocol](../plans/phase-1/protocol.md#campaign-budget)). The last bullet of the 2026-09-25 execution model and the last sentence of the "Superseded" paragraph of the 2026-10-01 amendment still call the slice budget a closure rule. That rule no longer exists. The campaign line reports cost. It never blocks a run and never holds a slice open.
- **No test depends on another test.** The legacy within-file chains, their producer metadata and their chained preconditions are removed. `lib/testing/spec-support/spec-independence.ts`, run by `lib/testing/spec-support/spec-conventions.test.ts`, rejects a declared producer, a chained value, a checkpoint handoff, module state that one test writes and another reads, and a wall-clock date read at module load. The two measured performance specs keep their seeded-profile handoff, because their files are measurement-digest inputs. The [enforcement-ladder backlog](../technical/enforcement-ladder-backlog.md) tracks that exception.

## Amendment 2026-10-17: accepted text restored

A decision record is immutable once accepted. The overhaul commit `20c9ca8` of 2026-10-05 rewrote fourteen accepted lines of this record in place: moved module paths, links to records that Git alone keeps, and rules that later amendments had superseded. The rewritten lines above supersede them; the accepted text was, in the order of the record, with each dead link target in backticks:

> - **Status:** accepted (2026-09-06)

> The preceding hardening review fixed concrete defects but did not resolve those structural costs. Its qualified closure (`../plans/phase-1/hardening-2026-09/03-uiux-and-test-reliability.md`) remains historical evidence, not a new acceptance standard.

> `lib/testing/coverage-map.json` owns the mapping from flows to evidence. Its validator checks catalog identities and hashes, reference validity, and executable group ownership. A reviewer checks that the assertions prove the complete behavior. A title, file reference, or copied catalog identifier is insufficient.

> `lib/testing/test-groups.ts` owns executable groups, source scopes, producer prerequisites, and isolation requirements. Each application browser group owns its disposable data, role sessions, checkpoints, and output files. Separate groups do not inherit mutable state. A genuinely connected business journey retains ordered stages and verifies its producer preconditions.

> Normal change acceptance uses the complete selected change plan. Selection combines explicit domain relationships, imported code dependencies, shared inputs, and test definitions. Unknown executable ownership selects broadly. Selection must not assume a directory name proves independence.

> Release and wave acceptance use all local audit groups, the integrated Golden journey, domain and mechanism units, component browser checks, SQL checks, static checks, and the cloud canary. They do not repeat separate Golden groups already included in the integrated journey. Full cloud application batteries are no longer routine wave gates. Additional provider-specific cloud checks require a named risk and scope.

> Each result records the selected group, relevant input fingerprint, environment identity, execution times, result, and underlying run evidence. Input additions and deletions count. A group remains reusable only when its own and shared inputs match. A later failure for those inputs invalidates an earlier pass.

> Independent passing groups may accumulate across separate executions on qualifying inputs. This does not waive a connected journey's ordering. The integrated Golden journey must pass from beginning to end in one owned world. Diagnostic reuse of a failed world's records cannot qualify as fresh acceptance proof.

> The default change plan and the complete release plan define their scopes. Explicit `--group` selection proves only the named subset. It must not be presented as full change or release acceptance. The practical commands and evidence paths live in [testing.md](../technical/testing.md).

> Amendment 2026-09-18 (pre-Wave-3 step 5): the environment-recovery retry compares the retained diagnostic with the failed run by the served build id and the target, no longer by the repository-wide candidate hash. The build id already proves the application unchanged (the preflight refuses a server whose receipt no longer matches), and the retry check proves the group's own inputs unchanged; the candidate hash also changed on a harness edit outside the group, which made a correct diagnostic stop counting after such an edit. Mechanism: `lib/testing/group-recovery.ts`.

> An unchanged failed group cannot be retried as acceptance until its cause is addressed. One environment-recovery retry is allowed after classification, a later matching retained diagnostic pass on the same served build and target (amendment 2026-09-18), and owned-world cleanup. Two same-input failures remain blocked. A preflight failure with no run or world is blocked verification and can be retried after environment repair without fabricating business evidence. Investigate the smallest relevant failure, classify it from evidence, add prevention, and rerun the affected group. Unexplained repetition stays blocked. Do not manufacture progress through complete-battery reruns, timeout increases, or repeated budget extensions. Preserve cumulative campaign cost and historical failures.

> The implementation plan (`../plans/phase-1/hardening-2026-09/04-testing-system-restructure.md`) owned the 2026-09 rollout. Acceptance of this policy is not a claim of a fixed speedup, a zero-flake guarantee, a security certification or a production release.

> The P1-24a campaign (2026-09-23 to 2026-09-24) cost fourteen hours of verification and thirty-five browser failures for six product defects, with the account in the incident log (`../technical/test-incident-log.md#2026-09-24-p1-24a-full-change-plan-three-attempts`, an entry that the log no longer holds). The cost came from the execution model, which no earlier repair had touched: every group repeated the preflight, two Playwright discoveries and two archive scans (about a minute per group); two support monoliths of nine thousand lines made every helper edit rerun every browser group; every spec ran in serial mode and revealed one failure per run; per-user preferences persisted between the tests of a file; and a lagging local Realtime service was diagnosed after the fact, never before a measurement. The owner ruled that the model changes, not the guidance.

> - Specs run their tests in file order and continue after a failure; a dependent test guards its producer with a chained precondition and fails fast. Serial mode and `maxFailures` are gone; a convention test refuses `test.describe.configure` in a spec and the browser-server contract test pins one worker, no retries and no failure cap in the configs.

## Amendment 2026-10-26: the publication gate retired

[Decision 0009](0009-pull-requests-and-ci.md) retires the local publication gate: the pre-push hook, the evidence ledger, the review records and their coverage, and the advisory-age condition. CI on GitHub Actions runs the same groups through `scripts/verify.ts`, and its required check `Check` takes the gate's place; decision 0009 lists where each guarantee went. The independent groups, selection, repair mode, release mode and the failure rules of this decision stay.

## Amendment 2026-10-29: speed measurements, captures and sweeps leave the change plan

The owner decided this on 2026-10-29 for the CI overhaul (werk-flow/werkflow-planning#29). A change plan selected the layout sweeps by scope and by the shared-control row of the core set, the lab groups by scope, and CI added `audit:visual` for any rendered UI. In the three product PRs among the last ten merged into `main`, those groups were 10 to 12 of 46 to 58 selected browser groups, and each PR took 12 to 14 of CI's 14 browser shards.

1. `audit:lab:*`, `audit:performance:*`, `audit:visual`, `audit:visual:acceptance` and every `audit:layout*` group run in release mode, in CI's full runs (nightly and the release gate) and with an explicit `--group` only. A change to a group's own spec or test support still selects it, except a wall-clock group. This supersedes, in the 2026-10-01 amendment, `audit:layout` in the core set for shared controls and tokens, and the selection of lab groups by scope.
2. CI no longer adds `audit:visual` to a PR that changes rendered UI.
3. A tooling input, a change that runs every browser group, is a file that can change how every group installs, builds or runs. Of `.github/`, only `workflows/ci.yml` and `actions/` count. Of the runner, selection and local-stack folders, only the modules the runner scripts import count; a module only a spec, a check or a unit test imports selects its own groups. `vercel.json` no longer counts.

Known limit, accepted by the owner: a layout, accessibility or lab-count regression surfaces in the nightly run or the release gate, not on its PR. The author of UI or data-path work runs the matching group with `--group`. Rules and commands: [testing.md](../technical/testing.md#how-selection-works).

## Amendment 2026-10-29: a fixed set of critical journeys per change

The owner decided this on 2026-10-29 for the CI overhaul (werk-flow/werkflow-planning#34). Scope selection pulled a third or more of all browser groups into a change in a broad area: scope `work` alone selected more than 30.

1. A change plan no longer selects browser groups by declared scope. It selects the owner-approved critical journeys (`CRITICAL_JOURNEYS` in `lib/testing/selection/change-triggers.ts`, at least one per role) when a product file, a migration, a dependency or shared test support changed, and any group whose own spec or support changed. This supersedes, in the 2026-10-01 amendment, the core set's fallback to `golden:gg-00` and the selection of browser groups by scope.
2. Permission tests keep their trigger: `audit:security:account` through the core set, and by declared scope every group that drives another organization's session (`outsiderPage`, derived from the spec) and every group of `ROLE_DENIAL_GROUPS`. A row names its role-denial tests and the stage-4 issue that proves them below the browser; that issue removes the row. The list is shrink-only.
3. Repair mode, release mode and full CI runs are unchanged. Every other browser group runs nightly and in the release gate.

Known limit, accepted by the owner: a regression that only a non-critical journey without a permission test exposes surfaces in the nightly run or the release gate, not on its PR. Rules and commands: [testing.md](../technical/testing.md#how-selection-works).

## Amendment 2026-11-08: the lab groups run on every product change

The owner decided this on 2026-11-08 (werk-flow/werkflow-planning#222). On 2026-11-07 two lab-count regressions reached `main` unseen, because a change plan selected the lab groups only for their own test code: werk-flow/werkflow-app#225 added two requests to the office's first load, and werk-flow/werkflow-app#241 two backend requests to a field checklist tick. Each turned every later full-run PR red until its fix landed. A lab group takes about a minute in CI.

1. A change plan, in CI and locally, selects `audit:lab:office` and `audit:lab:field` when a product file, a migration or a dependency changed, as it selects the critical journeys, and when their own spec or test support changed. Shared test support that a lab group does not import selects neither. This supersedes, in the first 2026-10-29 amendment, `audit:lab:*` among the groups that run only in release mode, CI's full runs and with `--group`, and the known limit for lab-count regressions.
2. A failed lab group starts repair mode like any group a change plan runs.
3. The wall-clock `audit:performance:*` groups stay out of every change plan. The lab gate itself, its references, ceilings and digests, is unchanged.

Rules and commands: [testing.md](../technical/testing.md#how-selection-works).

## Amendment 2026-11-12: the acceptance captures are groups by what a capture drives

Decided in the CI overhaul under owner decision 21 (werk-flow/werkflow-planning#294, #29). `audit:visual:acceptance` was one group of 319 captures whose spec imported every dialog opener. A change to its own test support selects a release-only group, so a one-line edit to a step helper reran every capture: 232 minutes on the loaded workstation on 2026-11-09, 22 minutes in a CI shard of its own since. In 70 CI runs of 2026-11-10 and 2026-11-11, 13 selected the group by diff: 6 through a new capture set, 4 through the capture fixture or a seeded record, 3 through a step helper or fixture.

1. The group is split by what a capture drives. The inventory rounds run as `audit:visual:acceptance:<group>`: one group per dialog opener module, `pages` for every page and tab, `standalone` for the screens outside the app shell. The open sets of single changes are the group `sets`. A group's spec imports only the openers it captures, so the 2026-10-29 rule, a change to a group's own test support selects it, now selects the captures that use the changed file. A rule test proves that every capture runs in exactly one group and that no group reaches another's openers.
2. Release mode and CI's full runs still run every capture. The amendments above that name `audit:visual:acceptance` apply to every `audit:visual:acceptance:*` group.
3. In CI the visual groups share shards of their own instead of one shard each.

Measured on 2026-11-12: all 13 groups passed on Boat with the 1,222 images of the sets before the split, under unchanged names. Replayed on the last 30 commits of `main`, 9 selected the old group; 4 of them now run 58 to 130 captures, and the 5 that change an inventory, the capture fixture or the run reporter still run all 319. A change that only adds a set runs the 58 captures of `sets`. A change to `tests/golden/support/steps/work.ts` runs 5 groups with 122 captures.

Known limit: the dialog inventory is one file that every group imports, so a change that adds a dialog still selects every group.

## Amendment 2026-11-12: a layout sweep runs when what it audits changed

Decided in the CI overhaul under owner decision 21 (werk-flow/werkflow-planning#29). On 2026-11-12 werk-flow/werkflow-app#393 changed where the job edit dialog puts the focus. `audit:layout:job` refuses that, but neither the PR's plan nor the push to `main` selected the group, because the first 2026-10-29 amendment runs the layout sweeps only in release mode, CI's full runs and for their own test code. The failure surfaced an hour later on unrelated PRs whose plans did select the group, and held them. Of the last 60 merged PRs, 20 changed a page or dialog a sweep audits, and 8 of them ran a plan without any layout sweep.

1. A change plan, in CI and locally, also selects `audit:layout:<area>` when a product file under `app/`, `components/` or `hooks/` changed that its audited pages, tabs or dialogs render: the page and loading files of its routes, the components of its dialogs, and what they import (`lib/testing/selection/surface-closure.ts`). This supersedes, in that amendment, the change-plan rule for these groups; the other sweeps (`audit:layout`, `audit:layout:viewports`, `audit:layout:standalone`) keep it.
2. A file that more than five areas render is a shared control or shell: it selects no sweep, and the nightly full run checks it. An audited page or dialog always selects its own sweeps.
3. A rule test fails when an audited page or dialog does not select the sweep that audits it.

Measured on the same 60 PRs: 7 of the 32 that planned by diff gain sweeps, 18 sweep runs and 3 shards in all, at most 4 sweeps on one PR. Known limit: a change to a shared control or to the data layer surfaces in the nightly run, as before.

## Amendment 2026-11-27: the visual references run on every change that can render

Decided for the CI hill climb, as an owner priority. werk-flow/werkflow-app#694 changed the offer page's header. Its merge-queue run selected 46 browser groups but not `audit:visual`, because the first 2026-10-29 amendment runs it only in release mode, CI's full runs and for its own test code. The next full run failed the offer's text reference, and `main` stayed red for two hours (alerts #720, #721). #700 had already repaired the same references after an earlier change.

1. A change plan, in CI and locally, selects `audit:visual` when any file changed except test code, documentation and repository tooling (`lib/testing/selection/group-selection.ts`). For `audit:visual` this supersedes both items of that amendment: it is no longer release-only, and CI adds it to every PR that changes rendered UI. The references compare every family's pixels and exact text, so a page, a shared control, a reader or label under `lib/`, a public asset loaded by URL, a migration behind a read, a dependency or the CSS toolchain can each move one. The rule lists what renders nothing, so a new kind of input selects the group until it is listed. In CI, a dependency change that moves only lint and type packages selects no browser group, this one included. An import closure from the pages missed deleted routes and assets, and it widens to every file at its first unresolved import anyway.
2. A changed reference image or text selects the group and moves its proof, since Playwright loads it by path.
3. A failed `audit:visual` still starts no repair mode.

Measured with `scripts/ci-plan.ts` on 9 merges of 2026-11-27: 7 gain the group. 5 of the 7 add a visual shard of about 10 job-minutes (about 5 min of setup and 5 min of tests). The other 2 fit it into their existing visual shards. 19 of the last 30 merges on `main`, about 12 hours, select it: 17 product changes and 2 reference updates, no tooling change. That is at most about 190 job-minutes per 30 merges, about 4 % of the 9,000-minute daily guard if 60 merges land in a day.

## Amendment 2026-12-20: four workers on a Boat machine

The owner approved a trial and, if it held, the switch. A Boat machine runs up to four groups at once by default (`scripts/verify.ts`); a workstation and CI keep one, and `--jobs` or `WERKFLOW_VERIFY_JOBS` still sets any count. The component contracts now share the workers too (`overlapsNeighbours`): they need no server, account or test world. SQL groups and groups that measure time still run alone, so this changes no verdict. The 2026-09-25 default followed a six-core workstation sharing one server; a Boat `large` machine has 8 vCPU and 16 GB to itself.

Measured on 2026-12-20, each run on its own machine, at `main` `ed05e9479`, with the 27 groups of a screen package's run: the 9 component areas, 9 layout groups, 3 visual groups, a lab group and 5 golden groups. One worker passed all 27 in 68.6 min for $0.087. Four workers passed all 27 twice, in 30.0 and 38.5 min, for $0.041 and $0.052; the second machine ran every group, contracts included, about 1.4 times slower. A shared layout group ran about 1.25 times longer, as the four share the server. The contracts' slowest test took 6.4 s against 6.1 s alone, under its 15 s timeout, and memory peaked at 8.4 GB.

## Amendment 2026-12-31: the drift checks run as their own two groups

Decided by the lead of werk-flow/werkflow-planning#1274. `audit:visual` held the pictures and the drift checks of every converted screen, 14 to 19 min on one shard, which decided how long nearly every merge queue run took. The pictures stay `audit:visual`. The drift checks run as `audit:visual:drift:admin` and `audit:visual:drift:team`. Every change outside test code that selects one of the three groups selects all of them. A change to test data selects only the groups that read it: a reference picture the pictures, a list of converted screens the drift checks. Every test is kept. A drift check compares no picture, so its failure can no longer be classified as `accepted-change`.

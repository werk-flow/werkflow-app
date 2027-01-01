# 0012 — Pull requests, CI, review and releases

- **Status:** accepted (2026-11-28), supersedes [decision 0009](0009-pull-requests-and-ci.md) and the release cron of [decision 0011](0011-ci-profiles.md)
- **Date:** 2026-11-28
- **Owner:** Product owner (Tamay), decided on 2026-11-28 as a restatement of the rules then in force
- **Affects:** every change, merge and release; [coderabbit.md](../technical/coderabbit.md) holds review levels, babysitting and the merge gate, [testing.md](../technical/testing.md#ci) the CI tiers and selection, [environments.md](../technical/environments.md#release-and-rollback) release and rollback

## Context

Decision 0009 grew to a base decision and about 40 dated amendments, many of which replaced earlier ones. An agent could not tell the current rule without reading all of it. This record states the rules in force on 2026-11-28 in one place. Decision 0009 and Git keep the history and the measurements behind each change.

## Decision

| Branch | Role | Database | How it moves |
| --- | --- | --- | --- |
| a task branch | one task in its own worktree, one small pull request | the local stack for tests, DEV through `bun run env:dev` | its thread pushes it and opens a draft PR |
| `main` | the staging trunk | DEV | the GitHub merge queue squash-merges a PR whose queue run passed |
| `production` | production | PROD | only the `release` workflow fast-forwards it to a green `main` commit |

### Pull requests

1. Every task is a worktree, a branch and one small PR that solves one problem. Nobody commits to `main`. Small PRs keep parallel agents out of each other's way and keep a review readable.
2. A change of a few lines with no behavior effect rides along in a PR that has to run anyway. It gets its own PR only when none is open.
3. A PR opens as a draft, before its first `sol-loop` round. Marking it ready (`gh pr ready`) means "enter the queue".
4. At most one migration per PR, with its regenerated types, expand-only ([the migration rule](../technical/environments.md#the-migration-rule)). Expand-only keeps a code rollback safe, because the older code still fits the newer schema.
5. The PR template's Deletion pass section is a Tier 3 review point (`.github/pull_request_template.md`).

### CI

6. GitHub Actions runs CI, on the `fleet` profile that `ci/profile.json` names. The frozen `local` profile on the owner's machines is the fallback; [decision 0011](0011-ci-profiles.md) owns the profiles and [ci-local-fallback.md](../technical/ci-local-fallback.md) the switch back. The stand-in queue `scripts/ci/queue.ts` belongs to that fallback and is not in use.
7. `Check` is the one required status check, from GitHub Actions. It is the aggregate job of `.github/workflows/ci.yml` and fails closed (`lib/testing/ci/check.ts`). `scripts/verify.ts` is the engine, locally and in CI.
8. A PR's run is the fast tier, draft or ready. Only a new head starts it (`pull_request` `opened` and `synchronize`): a title, body or label change would displace the head's green `Check`. Marking a PR ready starts no run. `list-growth.yml` reruns the fast tier when the `approved: list growth` label changes.
9. The queue's run is the integration run. It adds the component contracts and the browser groups that `lib/testing/selection/ci-plan.ts` selects against the queue's base. Browser groups are the slow part, so each PR runs them once, on top of the newest `main`. `bun run test:verify` on Boat is the agent's early warning before ready.
10. A push to `main` reuses the queue run of the same landing, the same tree, base and planned work, and runs nothing again (`lib/testing/ci/reuse.ts`). Without such a run it plans by its diff.
11. A full run is `ci.yml` called from a job named `Full run`, and runs every browser group. It runs nightly (`nightly.yml`, which skips a head that already has a green full run), on `main` at most every 6 hours from 06:00 to 20:00 Berlin when more than docs landed (`main-full-run.yml`, rule in `lib/testing/ci/full-run.ts`), and in the release when no green one exists. Full runs prove the wall-clock `audit:performance:*` steps without their timing gate. A shared runner's load makes a median noise, so wall-clock timing and the cloud canary stay local release checks ([performance.md](../technical/performance.md)).
12. Every runner runs the limits the repository sets. No timeout or budget factor carries over to a new runner without its own decision, and `test-hygiene/no-fixed-time-limit` fails on a fixed wall-clock limit in a test.
13. GitHub secret scanning alerts and does not block: push protection stays off, because test data could stop an agent mid-push.

### Review

14. The agent picks a PR's level from its diff and states it in the PR. The owner may raise a level; an agent never goes below the rule. [coderabbit.md](../technical/coderabbit.md#choose-the-review-level) owns the table and the procedure.
    - **Level 0**, no behavior effect (docs, comments, agent instructions, formatting): the agent's own read.
    - **Level 1**, any behavior change, the default: `sol-loop`, at most 3 rounds.
    - **Level 2**, security, authentication, permissions and RLS, migrations, personal data, deletion, time, the Zeitkonto, payroll, and money (prices, billing, Stripe, invoices): `sol-loop`, at most 5 rounds, then the external review that the broker assigns.
15. The external review comes last, once Sol is done, `Check` is green and the head is final. Each vendor review is scarce and a later push wastes it. The thread labels the PR `needs-coderabbit` and never asks a vendor itself. The broker, `ops/coderabbit-queue.py` in `werk-flow/werkflow-planning`, assigns CodeRabbit, Greptile or both by the PR's rank and each vendor's budget. CodeRabbit runs on the Essentials plan. Greptile's trial ends on 2026-12-11, then the free Starter plan applies. Automatic review is off for both.
16. No lead grants an extra Sol round; only the owner can, for one PR. A finding still disputed after the last round goes to the owner through the question tool, with each side and a recommendation. On a Sol usage limit the agent waits or asks the owner, and never substitutes another model. The `sol-loop` skill owns the loop.
17. The levels stay Tier 3 until the check in the [enforcement-ladder backlog](../technical/enforcement-ladder-backlog.md#testing-and-review) lands.

### Merging and the merge queue

18. A PR's own thread merges it once [the merge gate](../technical/coderabbit.md#the-merge-gate) holds, with `gh pr merge <n> --squash --auto`. A PR that changes `AGENTS.md`, or a "full stop" PR, waits for the owner's read and merge. The owner may merge any PR. Nobody merges with `--admin` or another bypass. Threads merging their own PRs means no coordinator thread has to stay alive.
19. The GitHub merge queue lands every PR. It tests each PR on top of `main` and the PRs ahead of it, so a branch need not be up to date before it queues, and a PR merges `origin/main` only to resolve a conflict. Each entry's own run must pass (ALLGREEN), so a failure names its PR and no PR lands on another entry's result.
20. The owner's `approved: list growth` label waives a shrink-only list's growth for that PR alone. A queue run waives growth only when each commit above `main` that grows a list belongs to a PR with the label (`scripts/ci/prepare.ts`, `approval`). Agents act through the owner's GitHub account, so the label binds them through review (Tier 3). [testing.md](../technical/testing.md#grow-a-shrink-only-list) holds the procedure.

### Releases

21. Code reaches PROD only through `.github/workflows/release.yml`. It ships a `main` commit only when the newest `Full run / Check` at exactly that commit passed, else it runs one and ships on green. It checks that DEV holds every migration, applies PROD's migrations, deploys the edge functions, advances `production`, promotes the build and checks production without reading its data.
22. PROD is live by 05:00 Berlin every weekday, because field workers clock in early. `ops/ci-alert.py` in `werk-flow/werkflow-planning` dispatches `release.yml` with `scheduled=true` at 03:30 Berlin, Monday to Friday. The workflow has no cron, because GitHub starts scheduled runs up to 10 hours late (`lib/testing/ci-schedule.test.ts` holds the times). A scheduled run ships only when `main` moved since `production` and is green; otherwise it changes nothing.
23. Any agent may start a release by hand when `main` is green and a change that is not risky should not wait, such as a bug fix. The `production` environment has no approval step.
24. DEV receives migrations only from `staging.yml` when a PR lands on `main`, before staging deploys. Vercel deploys from Git only the `production` branch (`git.deploymentEnabled` in `vercel.json`). PR branches never deploy, so the owner tries a user-visible change on staging after its merge.
25. [environments.md, "Release and rollback"](../technical/environments.md#release-and-rollback) owns the way back.

## Configuration this decision needs

An owner of the GitHub organization `werk-flow` sets these:

- The `main` ruleset: pull requests, squash merges only, linear history, no deletion or force push, and the required check `Check` from GitHub Actions, not strict. Its merge queue merges by squash with ALLGREEN, builds at most 2 entries and merges at most 2 at once, waits up to 5 minutes to fill a group of 2, and drops an entry after a 150-minute check timeout. The notifier wakes the PR's lead when the queue drops a PR without a failed run ([coderabbit.md](../technical/coderabbit.md#the-merge-gate)).
- The `production` ruleset: only a deploy key may update the branch, and the one deploy key is `werkflow-actions-release`, which the release job uses.
- Automatic deletion of merged branches, secret scanning on, push protection off, and the Actions secrets the workflows name.

## Rejected alternatives

- **A local gate beside CI.** Two gates that disagree are worse than one, and a gate that keeps its evidence on the machine whose agents it judges proves little.
- **A release cron.** GitHub starts it hours late, and a run that held a runner until 03:30 cost hours of job-minutes.
- **Browser groups on every PR push.** Most PR runs were cancelled by a newer push, and the queue tests the same groups on the newer `main` anyway.
- **Vercel previews of PR branches.** They spent the daily deployment limit, and staging on DEV shows the same change after merge.
- **The external review during Sol's first round.** Its fixes reran CI, and the vendor's budget went to a head that was about to change.

## Revisit triggers

- The queue regularly waits over an hour: raise the build concurrency. The weekly `CI queue` check in `health.yml` fails: lower it.
- GitHub Actions fails for the organization again: switch to `local` per [ci-local-fallback.md](../technical/ci-local-fallback.md).
- Greptile's trial ends on 2026-12-11: the broker's Greptile budget falls to the Starter plan.
- The repository turns private: Actions minutes and the review plans cost money.
- A second person merges: reconsider required reviews on the ruleset.

## Amendment 2026-12-03: CodeRabbit on level 1 PRs, a one-week trial

The owner started a trial, from 2026-12-03 to 2026-12-10. Rule 14's level 1 also gets one CodeRabbit review after `sol-loop`, which the broker assigns only while no level 2 PR waits. Greptile stays level 2 only. The broker ends the trial early at the first rate-limit refusal, and the PR then merges on Sol's review alone. Reason: CodeRabbit Essentials never refused a review at more than 120 a week, and demand, not the plan, limited it (werk-flow/werkflow-planning#29). The result decides whether to keep it, keep it for selected level 1 PRs, or revert. [coderabbit.md](../technical/coderabbit.md#choose-the-review-level) owns the procedure.

## Amendment 2026-12-03: Approval for unexplained integration cost

The owner decided that only unexplained integration cost needs approval. Plan measures selected browser and component groups before reuse, including on a PR's fast-tier run. Above the measured limit, a full-selection reason from the planner explains the cost. Otherwise each PR in the run must reference an open `ci-alert` or state its reason with a `CI cost: <reason>` line and carry `approved: ci cost` applied by the owner's GitHub account. Check reports the explanation. Plan fails without one and names the largest selected groups and their reasons. Actor verification identifies the GitHub account, with the shared-account limitation in rule 20. The [testing doc](../technical/testing.md#ci) names the Tier 2 mechanism and the measured limit.

## Amendment 2026-12-03: Per-PR cost and current approval evidence

Measure each queued PR against its own squash parent. A runtime dependency, a config that integration uses, an installed patch, or an unreadable Git diff explains the full selection under the cost rule. Conservative selection fallbacks still select every group. Approval events on the same PR head run in sequence. A growth event also reruns Plan if a cost label changed since Plan started. Check reports a cost denial from the failed Plan receipt of its own run and attempt.

## Amendment 2026-12-11: Reserve CodeRabbit reviews for level 2 PRs

The coordinator ended the [level 1 trial](#amendment-2026-12-03-coderabbit-on-level-1-prs-a-one-week-trial) and reserved CodeRabbit reviews for level 2, so level 1 merges on Sol's review alone. The trial delivered zero level 1 reviews because the fair-usage limit triggered the fallback, and CodeRabbit throttled requests for about two days. The median time from label to request for level 2 rose from 37 to 108 minutes. [Trial results, werk-flow/werkflow-planning#29](https://github.com/werk-flow/werkflow-planning/issues/29#issuecomment-7613574351)

## Amendment 2026-12-20: Every pull request goes to main

The owner decided that every pull request goes to `main`, epics included. An epic branch is not an option. A PR into one skipped the merge queue, so its component contracts and browser groups ran on none of its children, and the branch needed its own CI trigger, diff base and list baseline. `e17/new-design`, the last epic branch, merged in #1190, and those parts of CI, `check:changed` and the shrink-only lists are gone. Each child of an epic is a task branch with its own PR into `main`.

## Amendment 2026-12-22: GPT 6.3 Astra reviews, and sol-loop is astra-loop

The owner changed the reviewer of rules 14 to 16 from GPT 6.1 Sol to GPT 6.3 Astra at high effort and renamed the `sol-loop` skill to `astra-loop`. Budgets, steps and the proof rule stay. Where this record says Sol or `sol-loop`, read Astra and `astra-loop`. The [mining collector](../../lib/review-mining/sol-ledger.ts) reads PR lines with either name.

## Amendment 2026-12-23: CodeRabbit is the only external reviewer

The owner decided: "then we will drop greptile for now and stick to coderabbit and astra loop." Greptile's trial ran from 2026-11-27 to 2026-12-11, its 100 credits expired and the balance is 0. The free Starter plan this record expected is no longer on the price page. A review costs $1 a credit, 80% less with a connected ChatGPT account. A request on #1279 on 2026-12-23 was refused for lack of credits. This replaces Greptile in rule 15 and its revisit trigger: the broker asks only CodeRabbit, and no PR moves to another vendor.

## Amendment 2026-12-23: The daily CI limit slows merges down before it stops them

The owner raised the limit of about 9,000 job-minutes a day and refused a stop until midnight as its effect. No merge is held below a forecast of 15,000. Above it held PRs merge one at a time, and only 16,000 used minutes stop merges. GitHub names no limit: 16,091 minutes in 24 hours on 2026-11-26 and 27 passed, and the block of 2026-11-14 followed days of 18,000 and more. A line above 16,091 needs the owner. `ops/ci-alert.py` in `werk-flow/werkflow-planning` holds the lines (werk-flow/werkflow-planning#503).

## Amendment 2026-12-25: The CI minutes limit slows merges down, never stops them, and rises step by step

This replaces the amendment of 2026-12-23. It held merges at 15,000 job-minutes a Berlin day and stopped them at 16,000. On 2026-12-24 finished pull requests waited for hours until midnight. The owner decided: "I want to gradually increase those ceilings, because we will keep hitting the ones that we currently have, and it's genuinely an unacceptable bottleneck if we just say to ourselves that we mustn't exceed those ceilings just because of fear of getting banned." And: "I thought like once we hit the ceiling we just slow down merging and don't just stop it at all."

- **No stop.** Past the line, held PRs keep merging one at a time, each once the merge queue is empty.
- **The line counts the last 24 hours**, not the Berlin day. Two busy half-days no longer add up unseen, and midnight no longer releases everything at once.
- **It starts at 18,000 job-minutes.** GitHub names no limit. The block of 2026-11-14 followed days of 18,000 and more, but the 24 hours before 15:00 Berlin on 2026-12-24 held 21,483 without a block.
- **The CI lead raises it by 2,000 after every three days without trouble from GitHub**: refused or long-queued jobs, a warning mail or disabled Actions. On trouble it goes back to the last line that worked, and the CI lead tells the owner. A step needs no owner question.
- **Nobody holds a push because of the minutes.** Avoiding waste stays right: one push per review round, no needless proof branch.

`BUDGET_LINE` in `ops/ci-alert.py` (`werk-flow/werkflow-planning`) holds the current line and the steps so far (werk-flow/werkflow-planning#503).

## Amendment 2026-12-25: Claude Opus reviews while every Codex account is at its limit

The owner decided: "just always try astra across both accounts first and if both of them are currently empty then go for opus 5.6 on high as the reviewer". The instructions, budget and stop rules stay the same, and no kind of PR is split off. Before, review rounds waited for a usage reset. The [`astra-loop` skill](../../.claude/skills/astra-loop/SKILL.md) owns the order.

## Amendment 2026-12-25: The rules on how agents run live in werkflow-planning

The owner decided to move such agent instructions into the planning repository. They can change any day and say nothing about the code, and one sentence about a usage limit had to wait in the merge queue behind code. `ops/models.md` in `werk-flow/werkflow-planning` now owns the model and effort, the Codex account, the machine and the order of reviewers at a usage limit, and the skills link to it. The review levels, the budgets, the proof rule and the merge gate stay in this repository.

## Amendment 2026-12-25: The queue builds 4, the minutes line only warns, and Opus relieves CodeRabbit

The owner decided three things (werk-flow/werkflow-planning#1274):

- The queue builds 4 entries at once instead of 2. The merge size stays 2.
- The minutes line holds no PR. This ends the slowdown past the line.
- A rank 4 PR that waited 4 hours for CodeRabbit gets a fresh Opus's security review instead. Ranks 1 to 3 wait.

## Amendment 2026-12-25: A CodeRabbit review may come from the command line

The owner decided: "anything that needs a CodeRabbit review can just get the CLI review if the PR review currently isn't available because of the rate limit". On the Essentials plan the app gives one review an hour at our volume, and finished level 2 PRs waited for it. The same seat has a separate limit of five command-line reviews an hour. This changes rule 15: the broker hands out both kinds, and a PR gets one review, of either kind. It buys no credits. [coderabbit.md](../technical/coderabbit.md#the-coderabbit-queue) holds the current rule.

## Amendment 2026-12-25: The queue builds 5

The owner decided that the queue builds 5 entries at once instead of 4. GitHub runs 60 jobs at once for the organization. With 4 entries and the runs beside the queue, 50 ran at the peak of four measured hours. The projection for 5 is 58, for 6 it is 67 (werk-flow/werkflow-planning#1274). The merge size stays 2. The queue goes back to 4 when jobs wait more than 10 minutes or GitHub refuses one.

## Amendment 2026-12-25: A repair of main goes first

The owner decided that a repair of `main` may go to the front of the merge queue without a question each time (werk-flow/werkflow-planning#1274). Until it lands, every queued PR that selects the broken group fails, and the release cannot ship. All of these must hold:

- A test run proves that `main` itself is broken.
- The PR holds the repair and nothing else. A better selection or a cleanup is a PR of its own.
- The PR meets the merge gate, and the queue tests it in full.
- Only the CI lead or the lead of werk-flow/werkflow-planning#1274 moves it, and writes the case into that issue.

The price is one restart of the running entries, about 20 minutes for the queue. Several PRs that may go first move together, so the queue restarts once.

## Amendment 2026-12-25: A new advisory stops releases and dependency changes only

Owner decision, 2026-12-25 (werk-flow/werkflow-planning#1229). Every run with code asked for new advisories, so one published at any hour failed every finished pull request, although the affected package was already on `main`. From 21 to 24 December this removed 6 queue entries. Only a release, a full run and a change to the dependency inputs audit now. The nightly and the date look-ahead audit `main` twice a day under an alert of their own. The accepted cost: an advisory may be noticed up to about half a day later. No release ships an unreviewed one.

## Amendment 2026-12-26: The queue builds 6

The owner decided on 25 December that the queue builds 6 entries at once instead of 5. The merge size stays 2. The projection of 67 jobs was too high: with 6 entries, a full run of `main` and the date look-ahead at the same time, 54 of the 60 jobs ran at the peak, and no other job waited for a runner (werk-flow/werkflow-planning#1274). The queue goes back to 5 when a job waits more than 10 minutes or GitHub refuses one.

## Amendment 2026-12-26: No approval for integration cost

The owner decided on 26 December to remove the cost gate (werk-flow/werkflow-planning#1274). This withdraws both amendments of 2026-12-03 on integration cost: Plan compares no selection with a limit, and a PR needs no `CI cost:` line and no `approved: ci cost` label. The approval was never refused, so it only made PRs wait. The gate also failed at random, because GitHub cannot always name the PR of a queue commit right after a merge, and PRs with nothing wrong left the queue. The weekly cost report, the selection of tests and the approvals for growing lists stay.

## Amendment 2026-12-26: Deploy staging daily or by hand

Rule 24 now sends every merge to DEV and builds staging only on dispatch, after DEV migrations. The scheduled nightly dispatches staging if `main` has moved since the last successful dispatch or none succeeded. This also amends "Vercel previews of PR branches". To try a merged change before the daily build, [deploy staging by hand](../technical/environments.md#vercel).

## Amendment 2026-12-26: No fallback beside GitHub Actions

The owner decided on 2026-12-26 to remove the fallback CI from `main` (werk-flow/werkflow-planning#1274), because no workflow reached it and changes to the live CI still had to edit it. Rule 6 now reads: GitHub Actions runs CI. The revisit trigger "GitHub Actions fails for the organization again" no longer names a switch: the owner decides then, and the tag `archive/ci-fallback-2026-12-26` holds the removed code and its guide. [Decision 0011](0011-ci-profiles.md#amendment-2026-12-26-the-fallback-is-withdrawn) has the details.

Rule 10 named the ledger's reuse. On GitHub Actions a push reuses the merge queue's green run of the same commit (`lib/testing/ci/actions-reuse.ts`). The behavior is unchanged.

## Amendment 2026-12-26: The order of the queue follows the benefit

The owner expects the queue's order to follow what helps most, without a question each time (werk-flow/werkflow-planning#1274). This widens "A repair of main goes first" of 2026-12-25. A PR that meets the merge gate may go to the front when one of these holds:

- Waiting costs money.
- `main` or the queue is broken, and the PR repairs it.
- It blocks a release or many other finished PRs.

Being wanted sooner is no reason, because a jump restarts every running entry. The CI lead or the lead of werk-flow/werkflow-planning#1274 moves it, best right after a batch landed, and `scripts/ci/queue-text.ts --reason` posts the reason on the PR. Only the order changes: `Check`, the reviews and the queue's own tests stay the same.

## Amendment 2026-12-27: One command queues every PR

Rule 18 now uses `bun scripts/ci/queue-pr.ts <n>` at the [merge gate](../technical/coderabbit.md#the-merge-gate). Authors missed the separate command for text-only PRs, so the command puts those PRs first automatically. The previous amendment still governs jumps with `--reason "<why>"`.

## Amendment 2026-12-27: The review model list names every reviewer

The 4-hour review of a rank 4 PR ("The queue builds 4, the minutes line only warns, and Opus relieves CodeRabbit", 2026-12-25) no longer names Claude Opus. The owner decided on 26 December that Claude usage is the scarcer one and that reviews go back to Astra. `ops/models.md` in `werk-flow/werkflow-planning` names the model, so a change there needs no change here. The review still runs in a fresh thread that took no part in the build or an earlier round.

## Amendment 2026-12-28: CodeRabbit does not wait for `Check`

Rule 15 asked for CodeRabbit only once `Check` was green. The wait was serial and took about 13 minutes per level 2 PR (werk-flow/werkflow-planning#1274). A thread now adds `needs-coderabbit` when Astra is done, its own read is done and no push is planned, while `Check` still runs. A `Check` that is already red is read first. If `Check` fails later, the fix comes after the review, and a fix larger than a few lines gets one Astra round, as after a CodeRabbit finding. The merge gate still needs a green `Check` on the final head.

## Amendment 2026-12-28: Release the newest verified commit

Rules 11, 21 and 22 now let a [scheduled release](../technical/environments.md#release-and-rollback) ship an earlier green commit when the starting commit fails. A broken change on `main` should leave earlier verified work available to field workers. A manual release must include the fix that ends a rollback, so it never falls back.

## Amendment 2026-12-28: Text jumps only a long queue

`bun scripts/ci/queue-pr.ts <n>` puts a text-only PR first only when 6 or more entries are ahead. With fewer, its build starts at once in its ordinary place. A jump there restarted a front build that was 14 minutes old on average, to land the text 1 minute sooner at the median and 6 on average (queue of 27 and 28 December, werk-flow/werkflow-planning#1274). Jumps with `--reason "<why>"` stay as they are. The number follows the queue's "Maximum entries to build": change both together.

## Amendment 2026-12-28: Release fixes when production already has the advisory

The owner amended the 2026-12-25 advisory decision. Holding a verified release leaves customers exposed to the same flaw and delays other fixes. Only the release audit may warn and ship when the same advisory affects the same package version in the live build. A package name alone would excuse a second vulnerable version. A development tool cannot cover a new runtime dependency.

The branch alone cannot prove what customers get. Promotion can fail after the branch advances, and rollback leaves it in place. A rollback or an unconfirmed live commit rules out carrying a finding. An expired or outgrown exception for that finding alone cannot hold the release. All other audit failures still stop it.

Keep the alert and fix the dependency on `main`. PRs, the queue, and full runs keep their checks. A new full run can still fail before release selection. The change helps when an advisory arrives after the selected commit passed.

## Amendment 2026-12-29: Use the scheduled staging build

The scheduled nightly owns the [staging build](../technical/environments.md#vercel). This supersedes the manual build in the 26 December amendment. To avoid extra Vercel charges, agents wait for a build that includes their change before running a journey or inviting the owner to try it.

## Amendment 2026-12-29: staging command

DEV means [staging](../technical/environments.md#env-file-ownership). Use `bun run env:staging` on task branches.

## Amendment 2026-12-29: task branches

Use `env:staging` for canaries and inspection, `env:local` for application tests.

## Amendment 2026-12-30: No PR waits for the owner because of its files

The owner withdrew the reservation on `AGENTS.md`, so rule 18 now holds only a "full stop" PR for the owner: if the necessary tests pass and the CI system is valid, agents may merge any file. The review level and the merge gate judge such a PR like any other. "Full stop" stays as the owner's way to keep one merge. Releases and the `production` branch keep their own rules.

## Amendment 2026-12-31: No label lets a list grow

A PR waited for the owner's label on cases that were right for good, and the label taught nobody to fix the code. This withdraws rule 20, and with it the last sentence of rule 8 (werk-flow/werkflow-planning#1508). No label reruns the fast tier or waives a refusal, in a PR's run or in the queue.

What the label covered now has one of two answers. Debt only shrinks, and [code that moves takes its entry along](../technical/testing.md#grow-a-shrink-only-list). A case that is right for good is no debt: its own check demands a reason beside it, refuses an entry that exempts nothing, and leaves the reason to review. A list that protects a customer's data, a permission or money left the comparison only where its own check is at least as strict.

## Amendment 2027-01-01: A jump never restarts a running build

A jump with `--reason "<why>"` now waits until no queue build runs. The one exception is the repair of a red `main`: its own last run failed, so every queued PR that selects the group fails too. This narrows "The order of the queue follows the benefit" of 2026-12-26. A test that fails at random on `main` is no red `main`.

On 1 January, three jumps within 22 minutes canceled 17 running builds of other PRs, 10 machine hours, and nothing merged meanwhile (werk-flow/werkflow-planning#1274). Waiting for a young front build did not prevent it: each jump restarted builds that the jump before had just started.

The script does not know why a PR jumps, so the two leads who may pass `--reason` apply this rule. Text-only PRs past a long queue keep their own rule of 2026-12-28.

## Amendment 2027-01-01: Browser tests start once the build is ready

The owner made the trial of 31 December (werk-flow/werkflow-planning#1564) the standard. The production build is its own job, and a browser shard waits only for the plan and that build. A failed `Lint`, `Fast` or `Build` cancels the queue run, and `Check` needs all three.

Across 20 green queue runs, each compared with its own calculated old schedule, the median run fell from 26.0 to 18.5 minutes and the slowest from 49.7 to 44.1. Each run saved 6.1 minutes at the median and cost half a job minute more. No run with a failed `Lint` or `Fast` merged.

With six entries building, the queue fills all 60 machines and a job waited at most 6.4 minutes for one. Look at this again when a job waits more than 10 minutes, and do not build more than six entries on the same number of machines.

## Amendment 2027-01-01: A full run of main passes an advisory production already has

Owner decision, 2027-01-01 (werk-flow/werkflow-planning#222). An advisory published overnight failed the release's full run in its first job. The browser groups never ran, and the release fell back to an older commit, although customers already had the affected package. A full run of `main` now applies the release audit's match from [2026-12-28](#amendment-2026-12-28-release-fixes-when-production-already-has-the-advisory) against the `production` branch. A new or changed package with an advisory still fails it.

PRs and the queue stay strict. The release still audits the commit it ships and confirms the live build. The audit twice a day stays strict too: its alert opens and stays open until `main` holds the fix.

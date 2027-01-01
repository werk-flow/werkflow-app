# Pull-request reviews

One external review bot serves this repository, CodeRabbit, and [the review broker](#the-coderabbit-queue) hands out its reviews. Every PR to `main` gets the reviews its level needs ([decision 0012](../decisions/0012-pull-requests-ci-and-releases.md#review)): your own read, an `astra-loop` review by an outside model, called Astra here, and for the riskiest changes the external review the broker assigns. A reviewer is no authority. Check that a suggested fix keeps the SHK context, the role-specific workflows, the organization boundaries and field-worker usability.

`.coderabbit.yaml` points CodeRabbit at each virtue's owner doc. Automatic review is off. Change it only when an owner doc moves, a top-level folder needs its pointer, or the policy changes, and validate it against the schema its first line declares.

## How to work

### Choose the review level

Choose the level from the diff before you open the PR, and state it in the PR's Review section as one line, `Review level: <0|1|2>, because <reason>`. The review broker reads that line. The highest level any part of the diff reaches applies. The owner may raise a level; never go below the rule.

| Level | The diff | Reviews before ready |
| --- | --- | --- |
| 0 | No behavior effect: docs, comments, copy typos, agent instructions, formatting | Your own read of the diff |
| 1 | Changes behavior: product code, tests, CI logic, scripts. The default | `astra-loop` until Astra approves or its budget of 3 rounds ends |
| 2 | Touches security, authentication, permissions and RLS, a migration, personal data, data deletion, the Zeitkonto, time and payroll logic, or money logic such as prices, billing, Stripe and invoices (for example `supabase/`, `lib/auth/`, `lib/org/`, `lib/security/`, `lib/storage/`, `lib/time-tracking/`, `lib/time-accounts/`, `lib/time-corrections/`) | `astra-loop` until Astra approves or its budget of 5 rounds ends, then the external review that [the broker](#the-coderabbit-queue) assigns |

- Every level also needs `Check` green on the latest commit.
- Only level 2 requests and waits for an external review.
- When the owner says "astra loop", run the `astra-loop` skill alone. It owns the review loop, its budget and its PR line.
- A PR's own thread merges it once it meets the merge gate, whatever files it changes. A "full stop" PR waits until the owner has read and merged it. The owner may merge any PR.

Wrong turn: calling a change level 0 because it is small. A one-line change to a role check is level 2.

### Babysit a pull request

1. Open the PR as a draft after the [focused tests](testing.md#run-checks-while-you-work) and before Astra's first round (the `file-pr` and `astra-loop` skills). A PR's run, draft or ready, is the fast tier, and its `Check` reports that tier, green or red ([testing.md, "CI"](testing.md#ci)). The PR's component contracts and browser groups run once, in the queue's run. After `gh pr create`, call `link_pull_request`, handle the existing checks and comments, then call `watch_pull_request` and end your turn. T3 Code wakes you on a check result, a comment, a review or a conflict. Never poll, sleep or write a watcher. A delegated child never watches: the thread that started it watches its PR.
2. On each wake, act only on news newer than your last push: the failed job (`gh run view <run-id> --log-failed`, its `evidence-<job>` artifact) or new comments (`gh pr view <number> --comments`, inline threads in `gh api repos/{owner}/{repo}/pulls/<number>/comments`). When a wake needs no action, end your turn without a message.
3. Verify each finding against the source before you change anything. A CI failure follows [testing.md, "Failures"](testing.md#failures): read the open `ci-alert` issues first, then classify it before any repair, and never rerun until green. A failure in a group that `CI alert: main` names is that alert's, not yours. When `main` turns green again, `main-green-notice.yml` comments once on each open non-draft PR whose `Check` failed, which wakes your watch; act on it as [the merge gate](#the-merge-gate) says.

   A PR's run starts only on a new head ([testing.md, "CI"](testing.md#ci)). When `retarget-notice.yml` says the base changed, or a reopened PR's `Check` is missing or red, read a red `Check`'s failure first, then push a new head: `gh pr update-branch <number>`, or `git fetch origin <base> && git merge origin/<base>` with the PR's actual base. A branch that already contains its base gets no new head that way: push a fresh commit, such as `git commit --allow-empty`. A rerun never replaces a newer run. A retarget that conflicts with the new base gets no notice, as GitHub starts no run on a conflicting PR: the conflict wakes your watch instead, so merge the base.
4. A level 2 PR gets its external review at the end, from [the broker](#the-coderabbit-queue). CodeRabbit's reviews are scarce and Astra's are cheap, so make the PR as ready as the agents can before you send it: Astra approved, or its 5 rounds ended with every finding answered in the PR's Review section; your own read of the diff done; no push planned. Do not wait for `Check`; read a `Check` that is already red first. Then run `gh pr edit <n> --add-label needs-coderabbit` once, keep watching and work on something else. A push before the review arrives wastes it. CodeRabbit reviews a PR once: answer its findings in one fix push, give a fix larger than a few lines one `astra-loop` round, and never ask for another. Never comment `@coderabbitai` yourself: only the broker asks, so the budget holds. The broker messages your thread when it asks the app, and the review itself wakes you too. A [command-line review](#the-coderabbit-queue) reaches you as the broker's message instead, with the findings in one comment on the PR: answer each in the PR's Review section.
5. Fix a real finding in a new commit. Collect every finding of a round, Astra's and the vendors', and answer the round in one push; never push mid-round. Reply in its thread with what changed and the tier where its prevention landed ([decision 0005](../decisions/0005-enforcement-ladder.md)). Every comment follows the `leaving-pr-comments` skill.
6. Dismiss a false finding with the evidence that the code is right, and resolve the thread. Decline scope creep the same way and list it as a follow-up: unneeded tests, guards for cases that do not occur, extra compatibility. Every vendor finding gets a disposition.
7. A wake whose text ends "T3 Code stopped watching after 10 comment-only updates in a row" ended the watch. Handle its news, then call `watch_pull_request` again before you end the turn; otherwise no later check result wakes you. "Stopped watching, could not read it" usually means GitHub's rate limit is spent (`gh api rate_limit --jq .resources.graphql`). Wait for `reset` with one background command, then watch again.
8. When the level's reviews are done and every finding has a disposition, the PR is [finished](boat-budget.md). Pass the selected groups on Boat now, on the final head, as the early warning: `bun run test:plan`, then `bun run test:verify`. After a fix, run it again: it runs only what selection asks for. When Boat takes no such run today, [the budget](boat-budget.md#when-the-days-time-is-used-up) says how the PR goes on. Then mark the PR ready: `gh pr ready <n>`. Ready means "enter the queue": it starts no run, and the queue's run is the first CI run of the PR's component contracts and browser groups. A push runs the fast tier again, draft or ready.
9. When the PR meets [the merge gate](#the-merge-gate), run the merge command and report the level and the reviews it got. Keep the watch: T3 ends it when the PR merges. After the merge, report done and leave your worktree: the thread that settles yours removes it ([remove a finished worktree](machine-setup.md#remove-a-finished-worktree)). A "full stop" PR you hand back unmerged for the owner. Call `unwatch_pull_request` before every question to the owner too, so the thread reaches the owner's inbox.

What wakes a watch, as of T3 Code 0.1.9:

- T3 Code reads GitHub every 2 minutes. All changes of one read arrive as one wake.
- A new failed check, all checks passed, a check waiting for approval, no check reported after 15 minutes, and a new conflict each wake you. A pending check never does.
- Every comment or review not written by your own GitHub account wakes you, bots included. An edited comment counts as new, so CodeRabbit's edits and its "review started" notes wake you too.
- A push or a check change resets the count of comment-only wakes. Ten in a row end the watch (step 7).

Wrong turn: accepting a suggested diff verbatim. A reviewer sees the diff, not the product. A fix that weakens a role check or a German label to satisfy it is a regression.

### The merge gate

A PR is ready when all of these hold on its latest commit:

- The PR is no draft, and `Check`, the fast tier, is green.
- The proof covers every change in the diff.
- The level's reviews are done, and each finding is fixed or dismissed with a reason in its thread.
- GitHub reports the PR mergeable and not `DIRTY` (`gh pr view <n> --json mergeable,mergeStateStatus`). On `DIRTY`, merge `origin/main` into the branch, resolve the conflict, push, and wait for green again. Without a conflict, never merge `origin/main` to freshen the branch: the merge queue tests the PR on the newest `main`, and while `main` requires up-to-date branches it updates a queued `BEHIND` PR itself. The one exception is a `main-green-notice.yml` comment: merge `origin/main` and push, so CI runs on the fixed `main`, since a rerun tests the old merge commit again.
- Each group this PR selects that an open `ci-alert` issue's run failed has passed on the branch. List the failed groups of each alert's run (`gh run view <run> --log-failed | grep -E '\[verify\] [^ ]+: failed'`), using the full run a release alert links, and compare them with the log of the `Plan` job in the PR's `CI` run. `bun run test:plan` lists every cheap gate, selected or not. Pass the overlap with `bun run test:verify --group <ids>`. A red run in other groups never blocks a merge.

Once the gate holds, queue the PR and keep watching.

1. Run `git fetch` and take a last look at the PR.
2. Run `bun scripts/ci/queue-pr.ts <n>`. The command puts a text-only PR first when 6 or more are ahead. GitHub cannot jump a stacked PR, so queue a stack from its lowest PR up. A jump restarts the running builds, so it can wait up to 20 minutes for a cheap moment: keep the command running. Never jump the queue another way or use `--admin` or another bypass.
3. Watch for a comment from `merge-queue-notice.yml`. A failed run reports checks on the queue commit, so the comment on your PR wakes your watch.
4. On a comment, [classify the failure](testing.md#failures). If your PR is still queued and a PR ahead fails on its own for the same reason, leave yours alone. A push or removal costs its place. Otherwise push a fix and repeat these steps once the gate holds.

A jump restarts every running entry. For a PR that changes more than text, ask for a jump only when [the benefit outweighs the restart](../decisions/0012-pull-requests-ci-and-releases.md#amendment-2026-12-26-the-order-of-the-queue-follows-the-benefit). Waiting must cost money, the PR must repair a broken `main` or queue, or it must unblock a release or many finished PRs. While queue builds run, only the repair of a red `main` qualifies. Wanting it sooner never does.

Once the gate holds, give the PR number and a one-line reason to the CI lead or the lead of werk-flow/werkflow-planning#1274. Only those leads may add `--reason "<why>"`. The command posts the reason on the PR.

[The queue](../decisions/0012-pull-requests-ci-and-releases.md#merging-and-the-merge-queue) runs `ci.yml` on your PR over `main` and the PRs ahead. It merges yours when that run's `Check` passes. The run adds component contracts and browser groups. A runner without a queue runs them on the PR's up-to-date head. If a PR ahead fails before yours does, yours keeps its place and gets no comment. The queue tests it again without that PR.

A merge ends the watch without a wake (T3 Code 0.1.9). [The notifier](machine-setup.md#keep-the-agents-moving) tells each linked thread once, except settled or archived threads. It also wakes the lead after 20 minutes without activity if the queue drops an open PR without a failed run and no run is in progress. A check timeout can cause this.

No push, merge or full run waits for the CI minutes. Past their line, ci-alert on netcup only opens an alert.

### The CodeRabbit queue

The review broker is `ops/coderabbit-queue.py` in `werk-flow/werkflow-planning`. It runs every 10 minutes on [the netcup VM](machine-setup.md#background-jobs), so no thread has to stay alive to hand out reviews. CodeRabbit counts per PR author, and every PR has the same author, so all leads share one budget. On the Essentials plan it gave about two reviews an hour until its fair-usage limit refused at about 24 reviews in one day (2026-12-03) and throttled it for about two days (werk-flow/werkflow-planning#29; [rate limits](https://docs.coderabbit.ai/management/rate-limits)).

Every level 2 PR is ranked one of four ways:

| Rank | The PR | Why |
| --- | --- | --- |
| 1 | Names an open `ci-alert` issue in its body | It unblocks everyone |
| 2 | Changes money or time code (billing, Stripe, invoices, time tracking, the Zeitkonto, payroll) | A wrong amount or hour is the costliest defect |
| 3 | Changes database or access code (`supabase/migrations/`, `supabase/tests/`, `lib/auth/`, `lib/org/`, `lib/security/`, `lib/storage/`, `app/(auth)/`, `app/auth/`) | A gap in access exposes another company's data |
| 4 | Anything else | Lowest risk |

The broker reads the rank from the PR's changed files and the open `ci-alert` issues, never from what a thread says. Ranks 1 to 3 always wait for CodeRabbit.

CodeRabbit reviews in two ways, each with its own hourly limit: the app on the PR, and the CLI on the netcup VM. Both count the same, and a PR gets one review, from one of them. The app takes the first PR in line when its window opens. The CLI takes the next ones, as many as `coderabbit usage` allows. While the window is closed, a rank 2 or 3 PR at the front keeps its place for the app if the window opens within 65 minutes, because the app found a Major defect that the CLI missed in the trial of 2026-12-25. The broker posts the result of a command-line review as a comment on the PR and labels the PR `coderabbit-cli-reviewed`. The notifier of the machine where the PR's thread runs then tells the thread. `ops/coderabbit_cli.py` owns the setup of a command-line review: the app's review policy, `.coderabbit.yaml`, the PR description, `AGENTS.md`, and the code and database functions that the change uses.

A rank 4 PR waits at most 4 hours. Then the broker swaps `needs-coderabbit` for `coderabbit-released`, the notifier tells its thread, and the broker's comment asks for one full security review in a fresh thread that took no part in the build or an earlier round, with the review model that `ops/models.md` in `werk-flow/werkflow-planning` names. That review is the PR's external review: start it like an [`astra-loop`](../../.claude/skills/astra-loop/SKILL.md) round, answer its findings the same way, and post its verdict on the PR. If a later push moves the PR to rank 1 to 3, add `needs-coderabbit` again.

The broker's code, `ops/coderabbit-queue.py` in `werk-flow/werkflow-planning`, owns its rate bands and request steps. It requests in rank order, oldest label first, and tells the PR's thread when it asks the app, if the thread runs on the VM. It refuses a body with no review level or two different levels, and re-asks when CodeRabbit answers with a rate limit, "Review limit reached", "Head commit changed", or nothing for three hours.

Each machine logs its passes to `~/.local/state/coderabbit-queue.log`. Automatic review is off, so a PR without the label gets no external review.

### Give a review its context

When the diff needs context no owner doc holds, such as the slice's feature spec, link it in the PR description. A feature spec states only implemented behavior, so name a deliberate limit in the PR description. Otherwise CodeRabbit recommends building a planned workflow or removing deliberate infrastructure.

### Run a local pre-check

`bun run review` runs the CodeRabbit CLI on local changes. It is optional and never replaces the review that [the broker](#the-coderabbit-queue) assigns to a level 2 PR. It spends the same hourly limit as the broker's command-line reviews.

```bash
bun run review:doctor                                   # the binary and its authentication
bun run review                                          # uncommitted changes, AGENTS.md as context
bun run review -- --committed --base-commit <commit>    # committed work since a commit
bun run review -- findings                              # replay the stored findings
```

- Install the CLI only on a new machine ([machine setup](machine-setup.md#set-up-a-new-machine)). On a missing binary or authentication, report it; only the owner signs in.
- Over CodeRabbit's file limit, review in passes, one `--dir` per pass.
- On a quota limit, report it. Never retry in a loop.
- The owner authorizes sending repository code and review context to CodeRabbit, uncommitted changes included. The authorization does not cover buying credits or a subscription.

## Review quality

- Answer a CodeRabbit finding as a nit unless a command with its output, a failing test, or a concrete failing case you can reproduce shows the failure. Investigate unproven security findings at their reported severity, never dismiss them for lack of proof. Use [astra-loop's proof format](../../.claude/skills/astra-loop/SKILL.md#2-start-a-round).
- Zero findings certify nothing. A failed review stays missing; never present a manual review as a CodeRabbit review.
- Batch related corrections into one push. Stop an unproductive loop.
- A CodeRabbit Deep Scan is a separately billed whole-repository scan, not part of any required review. Get the owner's approval for the cost first. Its settings live in the dashboard, not in `.coderabbit.yaml`: it skips `tests/**`, `docs/**` and `.agents/**`, and it has a short repository context.

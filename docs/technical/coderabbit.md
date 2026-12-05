# Pull-request reviews

Two external review bots serve this repository, CodeRabbit and Greptile, and [the review broker](#the-coderabbit-queue) hands out both. Every PR to `main` gets the reviews its level needs ([decision 0012](../decisions/0012-pull-requests-ci-and-releases.md#review)): your own read, a `sol-loop` review by GPT Sol, and for the riskiest changes the external review the broker assigns. A reviewer is no authority. Check that a suggested fix keeps the SHK context, the role-specific workflows, the organization boundaries and field-worker usability.

`.coderabbit.yaml` points CodeRabbit at each virtue's owner doc; Greptile reads `AGENTS.md` and `CLAUDE.md` as its rules. Automatic review is off for both. Change it only when an owner doc moves, a top-level folder needs its pointer, or the policy changes, and validate it against the schema its first line declares.

## How to work

### Choose the review level

Choose the level from the diff before you open the PR, and state it in the PR's Review section as one line, `Review level: <0|1|2>, because <reason>`. The review broker reads that line. The highest level any part of the diff reaches applies. The owner may raise a level; never go below the rule.

| Level | The diff | Reviews before ready |
| --- | --- | --- |
| 0 | No behavior effect: docs, comments, copy typos, agent instructions, formatting | Your own read of the diff |
| 1 | Changes behavior: product code, tests, CI logic, scripts. The default | `sol-loop` until Sol approves or its budget of 3 rounds ends. During the trial below, then one CodeRabbit review |
| 2 | Touches security, authentication, permissions and RLS, a migration, personal data, data deletion, the Zeitkonto, time and payroll logic, or money logic such as prices, billing, Stripe and invoices (for example `supabase/`, `lib/auth/`, `lib/org/`, `lib/security/`, `lib/storage/`, `lib/time-tracking/`, `lib/time-accounts/`, `lib/time-corrections/`) | `sol-loop` until Sol approves or its budget of 5 rounds ends, then the external review [the broker](#the-coderabbit-queue) assigns: CodeRabbit, Greptile, or both |

- Every level also needs `Check` green on the latest commit.
- Level 0 never requests or waits for an external review.
- **Trial to 2026-12-10 (owner, 2026-12-03):** a level 1 PR also gets one CodeRabbit review. Once Sol is done and `Check` is green, label it `needs-coderabbit` and wait. The broker asks for it only while no level 2 PR waits, and never asks Greptile. At the first rate-limit refusal, or at the end date, the broker removes the label and comments: the PR then merges on Sol's review alone. werk-flow/werkflow-planning#29 holds the result.
- When the owner says "sol loop", run the `sol-loop` skill alone. It owns the review loop, its budget and its PR line.
- A PR's own thread merges it once it meets the merge gate. A "full stop" PR, or one that changes `AGENTS.md`, waits until the owner has read and merged it. The owner may merge any PR.

Wrong turn: calling a change level 0 because it is small. A one-line change to a role check is level 2.

### Babysit a pull request

1. Open the PR as a draft after `bun run check:changed` and before Sol's first round (the `file-pr` and `sol-loop` skills). A PR's run, draft or ready, is the fast tier, and its `Check` reports that tier, green or red ([testing.md, "CI"](testing.md#ci)). The PR's component contracts and browser groups run once, in the queue's run. After `gh pr create`, call `link_pull_request`, handle the existing checks and comments, then call `watch_pull_request` and end your turn. T3 Code wakes you on a check result, a comment, a review or a conflict. Never poll, sleep or write a watcher. A delegated child never watches: the thread that started it watches its PR.
2. On each wake, act only on news newer than your last push: the failed job (`gh run view <run-id> --log-failed`, its `evidence-<job>` artifact) or new comments (`gh pr view <number> --comments`, inline threads in `gh api repos/{owner}/{repo}/pulls/<number>/comments`). When a wake needs no action, end your turn without a message.
3. Verify each finding against the source before you change anything. A CI failure follows [testing.md, "Failures"](testing.md#failures): read the open `ci-alert` issues first, then classify it before any repair, and never rerun until green. A failure in a group that `CI alert: main` names is that alert's, not yours. When `main` turns green again, `main-green-notice.yml` comments once on each open non-draft PR whose `Check` failed, which wakes your watch; act on it as [the merge gate](#the-merge-gate) says.

   A PR's run starts only on a new head ([testing.md, "CI"](testing.md#ci)). When `retarget-notice.yml` says the base changed, or a reopened PR's `Check` is missing or red, read a red `Check`'s failure first, then push a new head: `gh pr update-branch <number>`, or `git fetch origin <base> && git merge origin/<base>` with the PR's actual base. A branch that already contains its base gets no new head that way: push a fresh commit, such as `git commit --allow-empty`. A rerun never replaces a newer run. A retarget that conflicts with the new base gets no notice, as GitHub starts no run on a conflicting PR: the conflict wakes your watch instead, so merge the base.
4. A level 2 PR gets its external review at the end, from [the broker](#the-coderabbit-queue). Vendor reviews are scarce and Sol's are cheap, so make the PR as ready as the agents can before you send it: Sol approved, or its 5 rounds ended with every finding answered in the PR's Review section; `Check` green; your own read of the diff done; the head final, with no push planned. Then run `gh pr edit <n> --add-label needs-coderabbit` once (the broker's label, whichever vendor reviews), keep watching and work on something else. A push before a vendor review arrives wastes it. Each vendor reviews a PR once: answer its findings in one fix push, give a fix larger than a few lines one `sol-loop` round, and never ask a vendor again. Never comment `@coderabbitai` or `@greptileai` yourself: only the broker asks, so both budgets hold. The broker messages your thread when it asks; the review itself wakes you too.
5. Fix a real finding in a new commit. Collect every finding of a round, Sol's and the vendors', and answer the round in one push; never push mid-round. Reply in its thread with what changed and the tier where its prevention landed ([decision 0005](../decisions/0005-enforcement-ladder.md)). Every comment follows the `leaving-pr-comments` skill.
6. Dismiss a false finding with the evidence that the code is right, and resolve the thread. Decline scope creep the same way and list it as a follow-up: unneeded tests, guards for cases that do not occur, extra compatibility. Every vendor finding gets a disposition.
7. A wake whose text ends "T3 Code stopped watching after 10 comment-only updates in a row" ended the watch. Handle its news, then call `watch_pull_request` again before you end the turn; otherwise no later check result wakes you. "Stopped watching, could not read it" usually means GitHub's rate limit is spent (`gh api rate_limit --jq .resources.graphql`). Wait for `reset` with one background command, then watch again.
8. When the level's reviews are done and every finding has a disposition, mark the PR ready: `gh pr ready <n>`. Ready means "enter the queue": it starts no run, and the queue's run is the first to run the PR's component contracts and browser groups. Pass the selected groups on Boat first, as the early warning: `bun run test:plan`, then `bun run test:verify` on the committed tree, the PR's one Boat run. A push runs the fast tier again, draft or ready.
9. When the PR meets [the merge gate](#the-merge-gate), run the merge command and report the level and the reviews it got. Keep the watch: T3 ends it when the PR merges. After the merge, report done and leave your worktree: the thread that settles yours removes it ([remove a finished worktree](machine-setup.md#remove-a-finished-worktree)). A "full stop" PR, or one that changes `AGENTS.md`, you hand back unmerged for the owner. Call `unwatch_pull_request` before every question to the owner too, so the thread reaches the owner's inbox.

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
- Each group this PR selects that an open `ci-alert` issue's run failed has passed on the branch. List the failed groups of each alert's run (`gh run view <run> --log-failed | grep -E '\[verify\] [^ ]+: failed'`), using the full run a release alert links, and compare them with `bun run test:plan`. Pass the overlap with `bun run test:verify --group <ids>`. A red run in other groups never blocks a merge.

Merge with `gh pr merge <n> --squash --auto`, after a fresh `git fetch` and a last look at the PR. The merge queue runs `ci.yml` on the PR on top of `main` and of the PRs ahead of it, and lands the PR when that run's `Check` passes ([decision 0012](../decisions/0012-pull-requests-ci-and-releases.md#merging-and-the-merge-queue)). That run adds the PR's component contracts and browser groups. A runner without a queue runs them on the PR's up-to-date head instead. Keep watching. The queue's run reports its checks on the queue's own commit, not on your PR; when it fails, `merge-queue-notice.yml` comments on the PR, which wakes your watch. The merge itself ends the watch without a wake (T3 Code 0.1.9), so [the notifier](machine-setup.md#keep-the-agents-moving) sends each thread that links the merged PR one message, once. A settled or archived thread gets none. The notifier also catches a PR the queue dropped without a failed run, for example on its check timeout: still `OPEN`, out of the queue and with no run in progress, it wakes the PR's lead once nothing has moved for 20 minutes. On the comment, confirm with `gh pr view <n> --json state,autoMergeRequest`, classify the failure ([testing.md, "Failures"](testing.md#failures)), fix it in a push, and run the merge command again once the gate holds. Never use `--admin` or another bypass.

When the day's CI budget runs short, ci-alert on netcup takes PRs of [rank](#the-coderabbit-queue) 3 and 4 out of the merge queue, then rank 2, and labels them `ci-budget-held` (werk-flow/werkflow-planning#503). It never holds an alert fix. Leave auto-merge off on a held PR: ci-alert queues it again by Berlin midnight at the latest, and takes it out again if you queue it yourself.

### The CodeRabbit queue

The review broker is `ops/coderabbit-queue.py` in `werk-flow/werkflow-planning`, named after its first vendor. It runs every 10 minutes on [the netcup VM, with the PC as backup](machine-setup.md#background-jobs), so no thread has to stay alive to hand out reviews. Both vendors count per PR author, and every PR has the same author, so all leads share each vendor's budget:

- **CodeRabbit** (Essentials): about two reviews an hour, measured with no refusal at more than 120 reviews a week (werk-flow/werkflow-planning#29; [rate limits](https://docs.coderabbit.ai/management/rate-limits)).
- **Greptile**: the trial ends 2026-12-11. After that, the free Starter plan gives 50 credits a month, at most 2 a day, so the broker uses it sparingly. A review takes 1 to 2 hours to arrive (werk-flow/werkflow-planning#29). Keep watching and work on something else.

Every level 2 PR is ranked one of four ways:

| Rank | The PR | External review | Why |
| --- | --- | --- | --- |
| 1 | Names an open `ci-alert` issue in its body | CodeRabbit and Greptile | It unblocks everyone, so two reviewers look first |
| 2 | Changes money or time code (billing, Stripe, invoices, time tracking, the Zeitkonto, payroll) | CodeRabbit, and Greptile while the day's budget lasts | A wrong amount or hour is the costliest defect |
| 3 | Changes database or access code (`supabase/migrations/`, `supabase/tests/`, `lib/auth/`, `lib/org/`, `lib/security/`, `lib/storage/`) | CodeRabbit; Greptile only, after 12 hours of waiting | It waits for the main reviewer longer before it changes vendor |
| 4 | Anything else | CodeRabbit; Greptile only, after 4 hours of waiting | Lowest risk, so it moves to Greptile soonest |

The broker reads the rank from the PR's changed files and the open `ci-alert` issues, never from what a thread says. Without Greptile budget nobody moves to Greptile: the PR keeps waiting for CodeRabbit. The broker's code, `ops/coderabbit-queue.py` in `werk-flow/werkflow-planning`, owns its rate bands and request steps. It requests in rank order, oldest label first, swaps `needs-coderabbit` for `coderabbit-released` when a PR moves to Greptile, and tells the PR's thread when it asks. It refuses a body with no review level or two different levels, and re-asks when CodeRabbit answers with a rate limit, "Review limit reached", "Head commit changed", or nothing for three hours.

Each machine logs its passes to `~/.local/state/coderabbit-queue.log`. Automatic review is off for both vendors, so a PR without the label gets no external review. Never relabel a `coderabbit-released` PR `needs-coderabbit`.

### Give a review its context

When the diff needs context no owner doc holds, such as the slice's feature spec, link it in the PR description. A feature spec states only implemented behavior, so name a deliberate limit in the PR description. Otherwise CodeRabbit recommends building a planned workflow or removing deliberate infrastructure.

### Run a local pre-check

`bun run review` runs the CodeRabbit CLI on local changes. It is optional and never replaces a level 2 PR's app review.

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

- Answer a CodeRabbit or Greptile finding as a nit unless a command with its output, a failing test, or a concrete failing case you can reproduce shows the failure. Investigate unproven security findings at their reported severity, never dismiss them for lack of proof. Use [sol-loop's proof format](../../.claude/skills/sol-loop/SKILL.md#2-start-a-round).
- Zero findings certify nothing. A failed review stays missing; never present a manual review as a CodeRabbit review.
- Batch related corrections into one push. Stop an unproductive loop.
- A CodeRabbit Deep Scan is a separately billed whole-repository scan, not part of any required review. Get the owner's approval for the cost first. Its settings live in the dashboard, not in `.coderabbit.yaml`: it skips `tests/**`, `docs/**` and `.agents/**`, and it has a short repository context.

---
name: astra-loop
description: Use when the user says "astra loop", and when you open or update a level 1 or level 2 pull request.
---

Adapted for WerkFlow from t3dotgg/tstack (MIT, [license](../LICENSE-tstack)).

# astra-loop

You own the change. An outside reviewer, called Astra in this skill whichever model runs it, reviews it in rounds until you agree or the budget ends. Answer each real finding with the smallest change. Push back on scope creep with evidence.

## Budget

- 3 rounds per PR at level 1 and 5 at level 2. Astra catches what it can before the broker assigns external review. Each is a hard limit. Only the owner can raise it, for one PR.
- The order: round 1 reviews everything. One push answers it. Round 2 confirms that push. Round 3 runs only when round 2 left a blocker or should open, and checks its fix.
- Stop early when a round returns only nits.
- One reviewer. Astra starts no subagents.
- Keep a ledger: finding id, severity, outcome.

## Converge or stop

A reviewer told to find problems always finds some, so more rounds never mean a better PR by themselves. Every round must close findings against the PR's one goal; move anything new and outside it into a follow-up issue, never into the PR. When a round raises more new findings than it closes, or the diff keeps growing, stop the loop and report it under Stop as disputed or budget ended.

## 1. Scope

1. Run `git status --short`. Leave unrelated changes out. If they do not separate cleanly, ask.
2. Run `git fetch origin`. The base is `git merge-base HEAD origin/main`. For a PR built on an unmerged PR it is `git merge-base HEAD origin/<that PR's branch>`, so the review reads only this PR's changes. After that PR landed, [the comparison](#4-next-round) shows whether another round is due.
3. Commit locally. Astra's worktree starts from your last commit.
4. Run the focused tests ([run checks while you work](../../../docs/technical/testing.md#run-checks-while-you-work)). The full `test:verify` waits until the reviews are done ([finished](../../../docs/technical/boat-budget.md)), so tell Astra it has not run; for a PR that fixes a defect, `bun run test:fails-first` too. Note any failure in the brief.
5. Before round 1, push and open the PR as a draft (the `file-pr` skill), and start the round without waiting for its `Check`. Never push while a round runs: repair a red `Check` in the push that answers the round.

## 2. Start a round

1. Before every round, read `ops/models.md` in `werk-flow/werkflow-planning`. It names the reviewer's model, effort and machine, and says how to notice and get past a Codex usage limit, which T3 does not report:

   ```bash
   git -C ~/code/werkflow-planning fetch -q origin && git -C ~/code/werkflow-planning show origin/main:ops/models.md
   ```

   Then call `orchestrator_capabilities`.
2. Call `delegate_task` with `role: "review"`, `mode: "async"`, `isolation: "worktree"`, the `target` that `ops/models.md` names, and `clientRequestId: "astra-loop-<branch>-r<round>"`.
3. End your turn and wait for the round's completion notice. Do not poll beyond the one look that `ops/models.md` asks for, and do not edit the scoped files while a round runs. Only a delegated round wakes you this way; a shell run never does ([wait for a long run](../../../docs/technical/testing.md#wait-for-a-long-run)).
4. A timeout, an error or silence is not approval. Cancel with `task_cancel`, confirm with `task_status`, and restart the round. At a Codex usage limit, follow `ops/models.md`.

Round 1 brief:

```
Review only. Do not edit files, commit, push, comment on GitHub, or start subagents.
Repo: <worktree path> Base: <sha> Head: <sha> Review level: <0|1|2> (<reason>)
Intent: <intent> Out of scope: <scope> Checks run: <command: result, one per line>
Diff: git diff <base>..<head> [-- <paths>]
Read AGENTS.md first. Judge against it and these owner docs: <docs the diff touches>.
Find bugs, broken callers, rule violations and mismatches with the intent. Skip style unless it hides a bug.
For a changed signature, shared helper behavior or export, use git grep to check every caller, including files outside the diff.
Judge each new or changed reason in an exception register: whether it is true, and whether the code could be fixed instead.
Flag code, tests or guards the intent does not need. Judge each test by docs/technical/testing.md, "Decide whether a test stays": flag one that fails it, and ask for one only with the future regression and why existing checks miss it.
blocker = the intended case is wrong or a hard rule breaks. should = a real bug callers will hit. nit = the rest.
Name the concrete input or state and wrong outcome. Without a concrete failing case, report no finding, except for the security exception below.
A blocker or should counts only with a command and its output, or a failing test, that demonstrates the failure. Otherwise downgrade it to nit.
If a security failure cannot be demonstrated quickly, keep its severity with unproven: <reason> and investigate it.
Reply:
VERDICT: APPROVE or CHANGES
S1 [blocker|should|nit] <file>:<line> <input or state> -> <wrong outcome>. Fix: <suggestion>   (stable ids across rounds)
Proof: <command and output, or failing test and failure output; for unproven security: unproven: reason>
```

## 3. Answer findings

Check each finding against the source and [round 1's proof requirement](#2-start-a-round) before recording its severity in the ledger. For non-security findings, another path, a rare case or a small cost is a nit, whatever its label.

- **Agree:** make the smallest fix. Prefer deleting or narrowing code to a new lock, cache, helper or option.
- **Disagree:** give evidence: `file:line`, a test, command output.
- **Out of scope or nit:** decline in one line and note a follow-up.

Rerun the checks and `git diff --shortstat <base>`. If review grew the diff, cut first. Then push the round once.

## 4. Next round

Start one only while budget remains and a blocker or should is open or behavior changed since the last approval. After the round's push, send the round 1 brief plus the ledger (`fixed:`, `disagree:`, `declined:`), the same base and the new head. Ask Astra to mark each old id `resolved` or `still open: <reason>`.

Skip the round when the PR's own diff is unchanged since Astra's last round, as after a pure merge of `main` or a conflict resolution that keeps your side. Prove it before you skip. Compare the PR's diff at Astra's last head with the diff now, without hunk positions and blob hashes, which a merge changes:

```bash
git diff -U0 <last-round-base>..<last-round-head> | grep -Ev '^(@@|index )' > before.diff
git diff -U0 "$(git merge-base HEAD origin/main)"..HEAD | grep -Ev '^(@@|index )' > after.diff
cmp before.diff after.diff
```

Skip only when `cmp` prints nothing, and write that result in the ledger. A skipped round uses no budget. Never use `git range-diff` for this: it ignores merge commits, so it misses a conflict resolution.

## 5. Stop

- **Agreed:** APPROVE on the current behavior diff, no blocker or should open.
- **Disputed:** a finding is still disputed after the last round. [Ask the owner](../run-epic/SKILL.md#ask-the-owner): the finding, Astra's side, your side with its evidence, and your recommendation first. A child hands the question to its lead, which asks. Keep working on what does not depend on it, and write the answer into the PR's Review section.
- **Budget ended:** name the commits Astra has not read and the open findings in the PR's Review section. A child hands back with them.

Put this line in the PR description:

`Reviewed with astra-loop: <N> rounds with <model>. Astra verdict: <approved|not approved>.`

Name the model that really reviewed, and each one with its rounds when they differ. Write "not approved" whenever the last reviewer did not approve the final diff.

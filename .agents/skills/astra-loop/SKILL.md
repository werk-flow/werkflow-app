---
name: astra-loop
description: Use when the user says "astra loop", and when you open or update a level 1 or level 2 pull request.
---

Adapted for WerkFlow from t3dotgg/tstack (MIT, [license](../LICENSE-tstack)).

# astra-loop

You own the change. GPT Astra reviews it in rounds until you agree or the budget ends. Answer each real finding with the smallest change. Push back on scope creep with evidence.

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
2. Run `git fetch origin`. The base is `git merge-base HEAD origin/main`.
3. Commit locally. Astra's worktree starts from your last commit.
4. Run `bun run check:changed` and the focused tests ([run checks while you work](../../../docs/technical/testing.md#run-checks-while-you-work)). The full `test:verify` waits until the reviews are done ([finished](../../../docs/technical/boat-budget.md)), so tell Astra it has not run; for a PR that fixes a defect, `bun run test:fails-first` too. Note any failure in the brief.
5. Before round 1, push and open the PR as a draft (the `file-pr` skill). Never push while a round runs.

## 2. Start a round

1. Call `orchestrator_capabilities`. The reviewer is always `gpt-6.3-astra` of the Codex provider with `reasoningEffort: "high"`, unless the owner names another model for this PR. Never pick a newer or older Astra, or another effort, by yourself.
2. Call `delegate_task` with `role: "review"`, `mode: "async"`, `isolation: "worktree"`, [the machine with room](../run-epic/SKILL.md#choose-the-machine) as `target.environmentId`, the Codex `providerInstanceId`, the model, and `clientRequestId: "astra-loop-<branch>-r<round>"`.
3. End your turn and wait for the round's completion notice. Do not poll, and do not edit the scoped files while a round runs. Only a delegated round wakes you this way; a shell run never does ([wait for a long run](../../../docs/technical/testing.md#wait-for-a-long-run)).
4. A timeout, an error or silence is not approval. Cancel with `task_cancel`, confirm with `task_status`, and restart the round. A Codex usage limit follows step 6.
5. A missing `gpt-6.3-astra` in `orchestrator_capabilities` is an owner item ([Decide or ask](../../../AGENTS.md#decide-or-ask)). Never substitute another model.
6. A round that fails on a Codex usage limit first starts again on a linked machine whose Codex login is a different account with usage left (`target.environmentId`, that machine's checkout in the brief); it stays the same round. With no such machine, it waits for the earliest reset and retries:
   1. Read the reset time from the error. Write it as ISO 8601 with an offset, such as `2026-11-13T15:40:00+01:00`; turn a relative time ("try again in 2 hours") into one from now.
   2. Start one notified wait until a minute after it ([wait for a long run](../../../docs/technical/testing.md#wait-for-a-long-run)). It exits 2 when the time does not parse:

      ```bash
      bun scripts/run-notified.ts --began "[astra-loop] waiting until" -- bun -e 'const until = Date.parse(process.argv[1]); if (Number.isNaN(until)) process.exit(2); console.log(`[astra-loop] waiting until ${process.argv[1]}`); await Bun.sleep(Math.max(until - Date.now(), 0) + 60_000)' '<reset time>'
      ```

   3. Wait as that section says: a lead ends its turn after `began work`, a delegated child polls with the printed command. Never sleep in the foreground.
   4. When the wait ends with exit code 0, restart the round with the same brief and `clientRequestId: "astra-loop-<branch>-r<round>-retry"`. The retry is the same round and uses no extra budget. Another limit means another wait and `-retry2`, not an owner item.
   5. After a limit, a lead runs one Astra round at a time until they all have a result. Rounds restarted together use up the new window before one finishes.
   6. An error without a reset time, or a wait that ends with another code, is an owner item. Never substitute another model.

Round 1 brief:

```
Review only. Do not edit files, commit, push, comment on GitHub, or start subagents.
Repo: <worktree path> Base: <sha> Head: <sha> Review level: <0|1|2> (<reason>)
Intent: <intent> Out of scope: <scope> Checks run: <command: result, one per line>
Diff: git diff <base>..<head> [-- <paths>]
Read AGENTS.md first. Judge against it and these owner docs: <docs the diff touches>.
Find bugs, broken callers, rule violations and mismatches with the intent. Skip style unless it hides a bug.
For a changed signature, shared helper behavior or export, use git grep to check every caller, including files outside the diff.
Flag code, tests or guards the intent does not need.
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

Write "not approved" whenever Astra did not approve the final diff.

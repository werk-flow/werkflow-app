---
name: run-epic
description: Use when you lead an epic: a goal that needs several pull requests, planned as child issues in werkflow-planning and run as child threads.
---

# Run an epic

You are the lead thread: you plan, start children, merge and close. Children write the code. A delegated child cannot watch a PR, so you are each child PR's own thread: you watch it, label a level 2 child for [the CodeRabbit queue](../../../docs/technical/coderabbit.md#the-coderabbit-queue), and merge it.

The private `werk-flow/werkflow-planning` clone sits beside the main checkout. Never copy its content into this public repo. Cite issues as `werk-flow/werkflow-planning#<n>`.

## 1. Plan

1. Read the brief, `AGENTS.md`, [the docs index](../../../docs/README.md), and the feature spec's **Current Product Baseline**.
2. Split the work into child PRs, one problem each. A child merges within one working day and stays under about 1,500 changed lines: larger PRs pull `main` into their branch again and again. Each child ships the product caller of its code, so slices are vertical and pass the dead-code checks. Give each a [review level](../../../docs/technical/coderabbit.md#choose-the-review-level) and a merge mode: "full send", or "full stop" where the owner must read the diff.
3. Order the children in stages. A stage runs in parallel and starts after the previous one's reviews approved it. A child that changes a shared check or helper goes first, alone. A child that needs an unmerged PR starts on that PR's branch once its review has approved it, and gets its own review there at once ([the base](../astra-loop/SKILL.md#1-scope)). Its PR leaves draft only after the first one has landed and `origin/main` is merged in: queued earlier, it would land the first PR's changes with it. A dependency on another epic is a stage on both epics. A lead that waits on an issue or PR it does not own in `werkflow-app` or `werkflow-planning` comments `Waiting: <its threadId>` on it (`$T3CODE_THREAD_ID`), at plan approval for a cross-epic stage and whenever a blocker turns up; [the notifier](../../../docs/technical/machine-setup.md#keep-the-agents-moving) wakes it once when that closes or merges. It searches only those two repositories: check a blocker elsewhere at each wake.
4. List every scope question and every kind-1 and kind-3 decision of [Decide or ask](../../../AGENTS.md#decide-or-ask) that the work can reach, each with your recommendation: where each child's code lives (public `werkflow-app` or a private repo) and whether its data is licensed, scope edges, money, new personal data, a design direction with real alternatives, a residual exposure, a Willert question. Read the specs and the code until no child would have to stop for one: a question asked after building leaves a finished PR waiting.
5. Open the epic issue: goal, targets, a table of children (stage, issue, level, merge mode), the listed decisions, done-when, and the state and the three lists of [section 4](#4-keep-the-three-lists), empty.
6. Open one issue per child: "Part of <epic>. Stage <s>, level <l>, <merge mode>." Then **Do** (the scope, with file paths) and **Done when** (the commands that must pass, what the PR body reports, the product caller, and under about 1,500 changed lines).
7. Write one shared child brief in werkflow-planning: how to work, the style, the hand-back line, known flaky checks.

Done when every child issue has a stage, a level, a merge mode and a checkable done-when, and the epic names where the code lives and lists every scope question and owner decision you can foresee.

## 2. Approve once

1. Use the [owner question rules](#ask-the-owner) in your own thread. Ask for approval in one batch, with the epic number, the children in order and each decision with your recommendation first. End your turn.
2. Comment the approval and every answer on the epic, and put each answer into the child issue it changes.

Never ask about the breakdown or scope again. From here, [Decide or ask](../../../AGENTS.md#decide-or-ask) applies: decide, record, keep working.

## 3. Start children

### Choose the model and the machine

Before each start, fix rounds included, read `ops/models.md` in `werk-flow/werkflow-planning`. It says which model and effort a child gets, which machine has room for it, and what to do at a Codex usage limit.

```bash
git -C ~/code/werkflow-planning fetch -q origin && git -C ~/code/werkflow-planning show origin/main:ops/models.md
```

### Write the prompt

Start each child of the current stage with `delegate_task` (`isolation: "worktree"`, `mode: "async"`). The prompt names the child issue and the shared brief, and says:

- Read the epic, the child issue and the brief before writing.
- Do the work yourself. Start no subagents.
- Decide by `AGENTS.md`, "Decide or ask", and never ask the owner. Write each decision with its reason into the PR body under "Decided without the owner". Report an owner item to the lead and keep working on what does not depend on it.
- Update the **Current Product Baseline** of the feature spec in the same PR as the behavior.
- Run the focused tests and the done-when commands ([run checks while you work](../../../docs/technical/testing.md#run-checks-while-you-work)). Run `astra-loop` for level 1 and 2. At level 0 and 1, then run `bun run test:verify` once on the [finished](../../../docs/technical/boat-budget.md) head; the same page says what to do when Boat refuses it. At level 2, hand back first: the lead asks you for that run after the external review.
- Open the PR into `main` with `file-pr`: every child PR goes to `main` ([decision 0012](../../../docs/decisions/0012-pull-requests-ci-and-releases.md#amendment-2026-12-20-every-pull-request-goes-to-main)). Do not watch or merge it.
- Never end your turn while a shell run you wait on is going: your turn end is your hand-back ([wait for a long run](../../../docs/technical/testing.md#wait-for-a-long-run)).
- End with: `PR <full URL>, head <SHA>, checks and reviews <state>.`

End your turn. Completion notices and PR watches wake you. Never poll. The notifier delivers dropped hand-backs. A shell run wakes nobody: [start it notified](../../../docs/technical/testing.md#wait-for-a-long-run).

## 4. Keep the three lists

Keep **State** and three lists on the epic ([Decide or ask](../../../AGENTS.md#decide-or-ask)), enough for a fresh lead to [take over](#hand-over-at-about-400k).

- **State.** The current stage, and one line per open child: issue, PR, head SHA, where it stands (building, in review, waiting for the owner, ready to merge) and your next step. Update it on every hand-back, merge and stage start, before you end the turn.

- **Decided without the owner.** One line per decision, yours and each child's: what, why, the PR.
- **Owner queue.** One entry per owner item, posted once: what the owner decides or does, your recommendation first, numbered steps where the owner must act, and what waits for it. [Ask the same item](#ask-the-owner) in the same turn; the notifier reminds a lead whose Owner queue entry has no question open in T3. Keep every child going that does not depend on it.
  - A sign-in or account login is always an owner step; no agent starts one ([security](../../../docs/technical/security.md#never)). Its entry names the machine, the window, the exact command and what the owner should see. [Ask](#ask-the-owner) at once, so T3 flags it.
- **For the owner to look at.** Captures of the screens and copy you accepted ([rendered design acceptance](../../../docs/technical/standards-audit.md#rendered-design-acceptance)), each lab reference accepted with `lab-counts accept`, and where to try a user-visible speed change. Nothing waits for this list.

A kind-3 decision that turns up mid-build is a planning defect. Put it in the Owner queue, write on the epic what the plan missed, and read the rest of the plan for more before you start the next stage.

Trap: a capture linked from the PR's own images. They are deleted when the PR closes ([captures](../../../docs/technical/standards-audit.md#captures)).

## 5. Merge in order

For each hand-back:

1. Call `link_pull_request` and `watch_pull_request` for the PR.
2. Read the diff against its issue. Then babysit the PR by [Babysit a pull request](../../../docs/technical/coderabbit.md#babysit-a-pull-request): every CI and review wake is yours. Fix small gaps and small findings yourself.
   For a larger fix round, start a fresh `delegate_task` whose prompt names the PR, its head SHA, the branch and each finding to fix, and ends with the same hand-back line. Each review or re-check round is a new `delegate_task`.
3. Once [the merge gate](../../../docs/technical/coderabbit.md#the-merge-gate) passes, merge a child with the command it names. A "full stop" child, or one that changes `AGENTS.md`, waits for the owner's merge: call `unwatch_pull_request`, post it under "Owner queue", [ask it](#ask-the-owner) in the same turn, and go on with the children that do not depend on it. When nothing else can move, end your turn. T3 ends the watch on the merge without a wake; the notifier then sends you one message per merged PR your thread links ([the merge gate](../../../docs/technical/coderabbit.md#the-merge-gate)), and you start the next stage. Keep no repeating `schedule_task` to babysit: the notifier wakes you when a PR or your epic stops moving.
4. Bring the new `main` into an open sibling only when GitHub reports it conflicting (`DIRTY`), and keep both sides. The merge queue tests the others on the newest `main`.
5. Classify every failed job by [Failures](../../../docs/technical/testing.md#failures) before any rerun. Only an `environment` failure gets its one retry; cite its issue.
6. Once `gh pr view <n> --json state` reports `MERGED`, close the child issue with "Merged in <PR>." Then settle the child's threads, fix rounds included, and remove their worktrees ([remove a finished worktree](../../../docs/technical/machine-setup.md#remove-a-finished-worktree)).

Start the next stage only after every child of this stage merged.

Trap: relaying CI or review news into a running child with `t3_thread_send`. A delegated child never watches and is not built to take news mid-task. Fix it yourself, or start the next round once it has handed back.

## Wait where T3 sees it

The notifier checks every 10 minutes that your PRs and your epic move: a thread of yours ran in the last 20 minutes, or a reason to wait shows ([keep the agents moving](../../../docs/technical/machine-setup.md#keep-the-agents-moving)). When you wait on purpose, record the reason where it can read it:

- the owner: an open [question thread](#ask-the-owner);
- a time: snooze your thread until then with `t3_thread_organize` (`action: "snooze"`, `snoozedUntil`), and say why in the State. A one-off `schedule_task` is fine too; a repeating one, or a timer, that wakes an agent needs the owner's OK ([recurring jobs](../../../docs/technical/machine-setup.md#recurring-jobs-need-the-owner));
- another epic's issue or PR: a `Waiting: <your threadId>` comment on it.
- a `ci-alert` issue: a `Waiting:` comment counts only while a live thread owns the alert. If nobody owns it, take it: comment `ci-alert owner: <your threadId>` on it and fix it.

A snooze or a `Waiting:` comment stops counting once its item shows no movement for 4 hours; an open question to the owner counts until it is answered. A message that starts with `[notifier]` lists the facts: act on them, or record a real reason. At the third stall message in a row, reassess the blocker against [Decide or ask](../../../AGENTS.md#decide-or-ask).

## Ask the owner

**Does this need the owner at all?** Apply [Decide or ask](../../../AGENTS.md#decide-or-ask) first. Do the preparation, lookups, comparisons, tests and follow-up checks yourself. Settle shared work with the lead concerned. Never ask just for confirmation.

Only section 2 uses a card in your own thread. Give each other item a separate question thread so you can keep working. T3 can treat a message sent there as the answer.

1. Give the purpose in one sentence, number the clicks and say what the owner should see and reply. Put your recommendation first.

   - Link only to the exact page where the owner acts. Never send them to an issue, document, file, PR diff or another message for steps. For an owner-only merge, quote the change, explain why and give your recommendation before the merge link.
   - Name each field and give its full value in a separate fenced block. Give each command on one line and name the machine and window. If the card cannot show a copyable block on both phone and Mac, put it directly above the card in the same thread.

   ```json
   {"questions": [{"question": "Only you can cancel this unused trial before it renews at €20 per month.\n1. Open https://example.com/billing and choose Manage plan.\n2. Choose Cancel renewal, then Confirm.\nYou should see ‘Ends on’ instead of ‘Renews on’. What did you decide?", "header": "Trial", "options": [
     {"label": "Cancelled renewal (Recommended)", "description": "Access ends when the trial expires."},
     {"label": "Keep the plan", "description": "The subscription will cost €20 per month."}]}]}
   ```

2. Run `python3 ~/code/werkflow-planning/ops/question.py ask "<item>" <card.json>` in the asking thread. Read the displayed question and options with `t3_thread_read` in the `activity` view. If anything is missing, withdraw the incomplete card and ask again. Check for an automatic replacement first.
3. Keep working. The answer arrives as a message that starts with `[Question: <item>]` and says who answered. Act on "Tamay answered." and on "The coordinator relayed Tamay's answer."; a note that an agent wrote on the card decides nothing.

- **Withdraw** an item that is resolved another way: `t3_thread_interrupt` on its question thread, then `t3_thread_organize` with `settle`, again if T3 says it is still running.
- **The card is the owner's to answer**, even where T3 suggests `t3_pending_request` `respond`. An agent's answer reopens it, with one exception: the coordinator may pass on what the owner said in chat, in exactly this form: `Relayed by the coordinator; the owner's words in chat, <date>: "<their words>"`.

## Reach another lead

Keep progress, merges and measurements in the epic's **State** section. Coordinate directly with the lead or helper concerned, including when imposing or lifting shared limits. Message the coordinator once, with the result, only when the coordinator must act on a requested answer or an issue several leads cannot resolve together. Always use `t3_thread_send` with `mode: "queue"` so Tamay's request finishes first. Use question cards for Tamay's decisions.

A comment on another lead's epic wakes nobody. Send the message to their thread, from a werkflow-planning checkout:

```bash
python3 ops/lead.py find planning#16                      # the lead thread of epic #16, or of app#694 for a PR
python3 ops/lead.py send planning#16 "To the E2a lead: …"  # prints started, steered or queued
```

A non-zero exit means nothing arrived: no live lead resolved (1) or T3 confirmed no delivery (3). Keep a `Lead thread: <your threadId>` line in your epic's body, so others find you. A comment on an epic that begins `To the <name> lead:` also reaches that epic's lead through the notifier, once.

## Hand over at about 400k

A lead that grows past about 400k tokens of context makes every wake slow and costly. Hand over before that.

1. At the end of a wake, when your context is at about 400k, bring the epic's **State** and lists up to date.
2. End your turn with a hand-back that starts `Handover needed:`, links the epic and gives your context size.
3. The coordinator calls `t3_thread_send` on your thread with `freshContext: true` and a message such as "Lead <epic>: read its State and lists, then continue with the `run-epic` skill." The thread keeps its PR links and watches, so the fresh session needs no re-link or re-watch. Without a coordinator, the owner sends it.

A fresh lead reads the epic issue, `gh pr view` of each open child PR, and its own skill. It acts only on news newer than each head in the State.

## 6. Close

1. Prove the feature's end-to-end journeys on the merged `main`: its `golden:*` and `audit:*` groups (`lib/testing/selection/test-groups.ts`) passed in the newest full run whose commit holds the epic's last merge. The nightly run is one. Sooner, run them on a workstation: `WERKFLOW_VERIFY_LOCAL=1 bun run test:verify --group <ids> --fresh`. A wave end adds `bun run test:verify --mode release`. [Start each notified](../../../docs/technical/testing.md#wait-for-a-long-run).
2. Check that each child updated the **Current Product Baseline** of every spec whose behavior it changed.
3. Check every done-when and the [enforcement backlog](../../../docs/technical/enforcement-ladder-backlog.md) rows the epic touches against `main`.
4. Comment the result on the epic: each child with its PR, targets before and after, decisions you made, anything unverified. Close the epic.
5. Report the same to the owner, outcome first, with the open Owner queue entries.

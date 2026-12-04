---
name: mistake-mining
description: Use for the monthly mistake mining, and when asked to turn repeated review findings into checks or guidelines.
---

# Mistake mining

Every review finding the author kept is a mistake that reached a PR. When the same wrong turn reaches two PRs, a reviewer is doing a check's job. This skill finds those wrong turns in the last 30 days of CodeRabbit, Greptile and sol-loop findings and gives each one a prevention at the highest tier that works ([decision 0005](../../../docs/decisions/0005-enforcement-ladder.md)).

## Run unattended

- The run never waits on the owner and never depends on the PC coordinator. An owner item goes once under "Owner queue" on werk-flow/werkflow-planning#790, recommendation first; keep working on everything that does not depend on it.
- `werkflow-app` is public. Finding text, PR evidence and the class table stay in `~/scratch/review-mining/` and on planning issues. A prevention PR cites its run issue as `werk-flow/werkflow-planning#<n>` and describes the mistake in its own words.

## 1. Collect

```bash
bun scripts/review-mining/collect.ts --days 30 --until <today, YYYY-MM-DD>
```

It reads every PR closed in the window, writes `findings.jsonl` and `summary.json` to `~/scratch/review-mining/<until>/`, and prints the summary. It never writes to GitHub.

- When it refuses for the shared GitHub REST budget, wait until the reset it names with one notified wait ([wait for a long run](../../../docs/technical/testing.md#wait-for-a-long-run)), then run it again.
- A `gh` failure or a page-cap failure stops the run. Report the message; never mine a partial window.

Done when `summary.json` exists for the window.

## 2. Settle what counts

Only kept findings count: disposition `fixed` or `accepted`. `declined` findings do not count; note their number per source for the report.

The collector reads dispositions by fixed rules, so two kinds need your judgment:

- Rows with `unknown`: read the finding at its `url` and its answer, then decide kept or declined. A vendor's review-body finding has no thread; it is kept when a later commit or the PR body shows the change.
- PRs in `solLedgersUnread`: their body names sol-loop rounds in prose the rules do not read. Read the PR's Review section and add each Sol finding by hand.

Done when every finding is kept or declined, and the declined count per source is noted.

## 3. Group into classes

A class is one wrong turn: the same mistake in reasoning, whatever the file. "A failed Supabase read rendered as an empty list" is a class; "bugs in `lib/inventory/`" is not.

1. Name each class by its wrong turn, in one line a later agent recognizes in a diff.
2. Count occurrences: distinct defects. The same defect raised by Sol and CodeRabbit on one PR counts once; two places in one PR count twice.
3. Read the previous run's issue (step 6). A class it listed once that appears again now counts both occurrences.
4. Search for an existing mechanism: `git grep` the rule's owner doc, `eslint-rules/`, `lib/conventions/` and the [enforcement-ladder backlog](../../../docs/technical/enforcement-ladder-backlog.md). When a check exists and the mistake still got through, the class's prevention widens that check.

Done when every kept finding sits in exactly one class.

## 4. Choose each prevention

For every class seen at least twice, take the first rung that works:

1. **Tier 1**: a type, an API or an architecture that cannot express the mistake.
2. **Tier 2**: a lint rule, convention test or check whose failure message names the fix and the doc.
3. **Safety net**: a test or a runtime guard that catches the mistake before it ships, or a way back.
4. **Prose**, only with the written reason the rungs above do not work. Its home is the owner doc of the virtue it serves, never a second copy.

A new check must be proven: it fails on the real offending commit, and a fixture reduced from that commit stays beside the check's test. Fix the check's existing breaches in the same PR, or give each a row in the backlog.

A class seen once gets no prevention. List it for the next run.

## 5. Report

File one issue per run in `werk-flow/werkflow-planning`, labelled `infra`, titled `Mistake mining <YYYY-MM>`, and link it in a comment on werk-flow/werkflow-planning#790. Its body:

- The window, the PRs read, and per source: findings, kept, declined, still unknown.
- The class table, most occurrences first:

  | Class | Count | Evidence | Tier | Mechanism | PR |
  | --- | --- | --- | --- | --- | --- |
  | The wrong turn | 3 | links to each finding | Tier 2 | One line: the check and what it refuses | `werk-flow/werkflow-app#<n>`, empty until opened |

- The classes seen once, one line each.

Done when the issue exists, #790 links it, and every class seen at least twice has a tier and a mechanism.

## 6. Build

One small PR per class, each at its own review level ([choose the review level](../../../docs/technical/coderabbit.md#choose-the-review-level)), through the `file-pr` and `sol-loop` skills. With several classes, lead the run's issue as an epic with the `run-epic` skill, one child per class. A prevention whose home is `AGENTS.md` waits for the owner's merge: put it in the Owner queue and build the rest.

Fill the PR column as each PR opens. The run is done when every class seen at least twice has a merged PR, or a written reason on the issue why it has none.

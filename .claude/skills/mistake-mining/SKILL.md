---
name: mistake-mining
description: Use for the monthly mistake mining, and when asked to turn repeated review findings into checks or guidelines.
---

# Mistake mining

Each month, review inactive planning issues and turn repeated CodeRabbit, Greptile and astra-loop findings into checks at the highest effective tier ([decision 0005](../../../docs/decisions/0005-enforcement-ladder.md)).

## Run unattended

- Run without the coordinator. Post owner decisions once under "Owner queue" on werk-flow/werkflow-planning#790, recommendation first. Continue independent work.
- `werkflow-app` is public. Finding text, PR evidence and the class table stay in `~/scratch/review-mining/` and on planning issues. A prevention PR cites its run issue as `werk-flow/werkflow-planning#<n>` and describes the mistake in its own words.

## 1. Collect

```bash
bun scripts/review-mining/collect.ts --days <days since the previous run's until> --until <today, YYYY-MM-DD>
```

The windows abut: read `until` on the previous run's issue (step 5); the first run took 30 days. It reads every PR closed in the window, writes `findings.jsonl` and `summary.json` to `~/scratch/review-mining/<until>/`, and prints the summary. It never writes to GitHub.

- When it refuses for the shared GitHub REST budget (it keeps 2,500 calls for the other agents), wait until the reset it names with one notified wait ([wait for a long run](../../../docs/technical/testing.md#wait-for-a-long-run)), then run it again.
- A `gh` failure, the page cap or a list that keeps moving stops the run. Report the message; never mine a partial window.

Done when `summary.json` exists for the window.

## 2. Settle what counts

Only kept findings count: disposition `fixed` or `accepted`. `declined` findings do not count; note their number per source for the report. The collector reads dispositions by fixed rules, so two kinds need your judgment:

- Rows with `unknown` or `open`: read the finding at its `url`, its answer and the commits after it. It is kept when a later commit or the PR body shows the change, declined when the answer refutes it. An `open` finding nobody answered and nothing changed stays unsettled.
- PRs in `solLedgersUnread` name `astra-loop` findings (source `sol`, from its earlier name `sol-loop`) the rules did not read, and reviews in `vendorBodiesUnread` announce more findings than were read. Add each missing finding by hand.

Done when every finding is kept, declined or unsettled, and the report has each count per source.

## 3. Group into classes

A class is one wrong turn: the same mistake in reasoning, whatever the file. "A failed Supabase read rendered as an empty list" is a class; "bugs in `lib/inventory/`" is not.

1. Name each class by its wrong turn, in one line a later agent recognizes in a diff.
2. Count occurrences: distinct defects. The same defect raised by Astra and CodeRabbit on one PR counts once; two places in one PR count twice.
3. Read the previous run's issue (step 5). A class it lists as seen once, from its own window or carried from an earlier one, adds that evidence to this run's count; a finding already counted (the same PR, source and finding id) counts once.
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

## 5. Review inactive issues and report

In the collection window's scratch directory, save the open planning issues untouched for 30 days before commenting.

```bash
gh api --paginate 'repos/werk-flow/werkflow-planning/issues?state=open&per_page=100' --jq '.[] | select(.pull_request == null and (.updated_at | fromdateiso8601) <= now - 30*86400) | .number' > inactive.txt
```

Once the command succeeds, fetch `origin/main`. Read each issue and its comments. Check the code on `origin/main`, the feature's Current Product Baseline and newer issues. For completed, superseded or obsolete work, comment with the evidence and close the issue. Keep live work open. See [werk-flow/werkflow-planning#1379](https://github.com/werk-flow/werkflow-planning/issues/1379#issuecomment-8096229698).

File one issue per run in `werk-flow/werkflow-planning`, labelled `infra`, titled `Mistake mining <YYYY-MM>`, and link it in a comment on werk-flow/werkflow-planning#790. Include these results.

- Counts of inactive issues found and closed alongside last month's counts.
- The window with its `until`, the PRs read, and per source: findings, kept, declined, unsettled.
- The class table, most occurrences first, with the columns Class (the wrong turn), Count, Evidence (a link to each finding), Tier, Mechanism (one line: the check and what it refuses) and PR (empty until opened).
- The classes seen once, one line each with their evidence, carried forward from earlier runs until the class recurs.

Check that #790 links the report and every recurring class has a tier and a mechanism.

## 6. Build

One small PR per class, each at its own review level ([choose the review level](../../../docs/technical/coderabbit.md#choose-the-review-level)), through the `file-pr` and `astra-loop` skills. With several classes, lead the run's issue as an epic with the `run-epic` skill, one child per class. The owner approved this monthly program on werk-flow/werkflow-planning#790, so skip run-epic's "Approve once" step: record that approval on the run's issue and start the children. Only decisions of the kinds in [Decide or ask](../../../AGENTS.md#decide-or-ask) go to the Owner queue, among them a prevention whose home is `AGENTS.md`, which waits for the owner's merge; build the rest meanwhile.

Fill the PR column as each PR opens. The run is done when every class seen at least twice has a merged PR, or a written reason on the issue why it has none.

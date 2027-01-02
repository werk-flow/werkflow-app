# Boat budget

The owner's rule (2026-12-23): Boat lives on the machine time its plan includes, shared out by day. The wallet stays untouched, except for a credit the owner releases for one billing period: `CREDIT` in werkflow-planning's `ops/boat-starts.py` names its amount, its period and the wallet balance it must leave. When the plan's time and the credit are used up, Boat stops and the owner is asked. No required test is ever dropped: the merge queue runs the same groups on GitHub before it merges.

## What runs on Boat

In this order of priority:

1. **A production problem**: a run that an open `ci-alert` issue needs. Put `WERKFLOW_BOAT_ALERT=<issue number>` before the command, and use it for nothing else.
2. **A finished PR**: its one full `test:verify`, as the early warning before the merge queue. **Finished** means that the level's [reviews](coderabbit.md#choose-the-review-level) are done, every finding has a disposition, and the head is the one meant to merge. The unit tests that `check:changed` hands to `test:verify` because they are too many count here too.
3. **What a workstation cannot make**: a needed capture or visual reference update, a migration's types and SQL groups, a focused run or replay under migration drift, an agent's Android emulator ([decision 0013](../decisions/0013-native-mobile-app.md)). Boat's own upkeep counts here: [the snapshot](boat-verification.md#rebuild-the-snapshot) and a new workstation's setup check.

Everything else runs on the workstation ([run checks while you work](testing.md#run-checks-while-you-work)).

## When the day's time is used up

A day is a UTC day. Its **share** is what the plan and a released credit had left when the day began, divided by the days left in the billing period. Its **stop** is twice the share. Unused money moves to the later days. The owner can raise both between two dates (`RAISE` in `ops/boat-starts.py`); the published `allowance` and `day_stop` include that.

| Boat charged today | Boat takes | Everything else |
| --- | --- | --- |
| Less than the share | 1, 2 and 3 | |
| The share or more | 1 and 2 | Runs on a workstation with room (`bun run room`), or after 00:00 UTC |
| The stop or more | 1 | A finished PR with a green `Check` goes to the merge queue without its Boat run. Its Verification section says "No Boat run: the day's stop". Groups the [merge gate](coderabbit.md#the-merge-gate) names must still pass first: run those on a workstation with room |
| Any, with $2 or less left of the plan and the credit | Nothing | As above, until the period ends. The thread that owns `Ops alert: Boat stopped` asks the owner whether the wallet may pay |

A run on a workstation is `WERKFLOW_VERIFY_LOCAL=1 bun run test:verify --group <ids>` beside `bun run test:server local`. A refused run started nothing and is no failure. Never start it again to get in.

## Use a machine well

Boat bills each second a machine runs, so fewer and fuller runs cost less.

- **One run per finished head, with all its groups.** The design skill's sweeps follow in one second run, because `--group` replaces the selection. Only a plan longer than a machine's life is split, and only its parts may run side by side:
  1. Split the plan on one commit, with no group in two parts. The PR checkout runs the first part. It keeps every `sql:`, `static:` and `audit:performance` group, because those run on the workstation when that is cheaper or Boat is unavailable.
  2. Give each further part its own worktree at that commit, in the folder that `bun scripts/boat/part-folder.ts ~/scratch/<PR>-part` prints in the PR checkout. Run `bun scripts/setup-worktree.ts` there, then copy the PR checkout's `.env.local` into it. A proof counts only under the same settings, and a machine refuses them under a path with another port. Both checkouts now name one test server address, so this worktree only starts its Boat run. Start no local test server or local test run there, even when Boat is unavailable.
  3. When all parts have ended, copy their new folders from `.agent-logs/verification` and `.agent-logs/playwright-runs` into the PR checkout, before any further run there and before the worktree goes.
  4. Before the PR enters the merge queue, `bun run test:plan --group <ids of all parts>` in the PR checkout shows `REUSE` for every group except `static:` ones, which never reuse a result: those passed in the first part. Any other group it shows as `RUN` runs again. Nobody vouches for it by hand.
- **Never the same commit twice.** After a failure, fix it, then `test:verify` runs only what selection asks for. A merge of `origin/main` without a conflict keeps a passed proof when the PR's own diff is unchanged ([the comparison](../../.claude/skills/astra-loop/SKILL.md#4-next-round)). Name both SHAs in the PR. Repeat a passed group only for a count that must be measured.
- **Static gates first.** Typecheck and lint pass on the exact head before the run. The machine would find the same error at a price.
- **Captures together.** Collect a PR's captures and reference updates into one run.
- **`large` machines.** A run uses four workers, whose memory a `default` machine does not hold.
- **Committed trees only.** `test:verify` sends a plan to Boat only while no path differs from `HEAD`, untracked files included (`uncommittedReason`, `verify-on-boat.ts`). It cannot tell whether the PR is finished: that is yours to judge (Tier 3). Focused runs and types still take an uncommitted tree ([backlog](enforcement-ladder-backlog.md#testing-and-review)).

## How the limit works

- **Source.** The netcup VM, which holds werkflow-planning's `boat-starts` lease (`ops/boat-starts.py`), reads Boat's `GET /limits` for the `WerkFlow` organization every minute with its own key, so the numbers hold every workstation's runs. The spend is the plan's used hours of a `default` machine at Boat's price for such an hour. Every create names the same organization (`boat-api.ts`).
- **Publication.** It writes `budget` into the lease's state every 10 minutes, and at once when a line of the table is crossed: `spent` of `cap`, `left` (the plan and `credit`, the released credit), `reserve`, `today`, `allowance` (the share), `day_stop`, `period_end`, `read_at`. A failed read keeps the last good reading beside its `error`, so it ages out. Read it in werkflow-planning with `git fetch origin '+refs/leases/*:refs/leases/*' && git show refs/leases/boat-starts:lease.json`.
- **Gate (Tier 2).** Before every start, a run fetches that state without a key (`lib/testing/boat/boat-budget.ts`) and judges it for its kind: `test:verify` as a finished PR's run, every other Boat run as the third kind. A reading over 20 minutes old, one it cannot fetch and an ended period count as used up. Boat is then [unavailable](boat-verification.md#fallback), with the reason in one line. `boat-api.test.ts` fails on a client method that starts a machine past the gate, and `lib/conventions/boat-api-client.test.ts` on any other file that names Boat's API.
- **Starts.** The plan includes a number of starts a minute, an hour and a day. Past it the wallet would pay, so the [start queue](boat-verification.md#machine-lifetime) accepts only a free start and waits up to 30 minutes for one.
- **Machines at once.** The owner sets the cap in Boat's dashboard. The lease publishes it as `machine_limit`; `DEFAULT_MACHINE_LIMIT` stands in for a missing value.
- **Alerts.** Each goes to a thread through ci-alert. `Ops alert: Boat wallet`: the wallet paid while the plan still had time, or beyond the credit. `Ops alert: Boat daily spend`: the day passed its stop. `Ops alert: Boat budget`: the share without a raise fell under half of an even share of the plan. `Ops alert: Boat stopped`: $2 or less is left. `Ops alert: Boat starts`: 75% of the plan's starts a day. `Ops alert: Boat start counter`: nobody read the budget for 45 minutes.
- **The owner's settings.** Auto top-up stays off. Boat's API does not show it, so no alert can watch it. Only the owner changes the plan, the cap of machines at once, or how Boat charges extra starts.
- **Exposure.** Runs already going finish past every line, each machine for at most 3 hours; the $2 pay for them. A run judges a lease up to a minute old, so a start can still pass just after a line is crossed. A branch without this gate stops only at the last line of the table. `account.read`, on all three workstations' keys, also reads the account, its wallet and its API keys' names, without their secrets.
- **Measure.** `spent_days` in the lease keeps each UTC day's charges for 14 days. The checkouts' `.agent-logs/boat-runs.jsonl` record each run's machine, commit and cost; a removed worktree takes its records along.

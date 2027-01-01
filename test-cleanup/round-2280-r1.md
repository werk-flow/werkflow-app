Review only, round 1 of at most 3, level 1. First run `git fetch -q origin main t3/1565-back-16 t3/1565-case-list && git checkout --detach 640b02b578dde0005bada400cb2bc55df9b400f7`. Then read `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md` for the repository's rules and the reply format, and follow that format. That brief is written for pull requests that delete tests; this one brings tests back, so the questions below replace its questions. The change is `git diff $(git merge-base HEAD origin/main) HEAD`.

PR: https://github.com/werk-flow/werkflow-app/pull/2280 (a draft, on purpose). After merged clean-up PRs, a reader found checks whose fault no remaining test catches. This PR brings 15 of them back, all unit tests of the CI tools and the test runner. `git show origin/t3/1565-case-list:test-cleanup/back-16.md` names each check with its exact fault; rows Q9 and Q11 stay out because their faults cannot happen in a real run. The PR body lists them too. No product file changes.

Checks on this head: the PR's `Check` is green (lint, unit tests, type check, build). The changed unit tests passed. Known and accepted: the queue script's own `catch` for the Tailwind scan stays untested. The builder saw each check fail with its fault and a variant planted and pass without it.

Ledger: none. New findings start at S1. For each check that comes back:
1. Does it fail on the fault the list names, for the right reason? Or would it also pass over that fault in a realistic variant? Look hard at fixtures: in the sister PRs the most common mistake was a fixture that supplied the value the check then reads, or a fixture that never reaches the product code with the fault. The second: `toBeVisible` passes for a clipped, 1 px or CSS-hidden element when the fixture loads no stylesheet.
2. Can it fail without a fault: a race, a fixed wait, a shared file or process, the machine's load, the environment of CI or a Mac, the date or time zone, the order of tests?
3. Does a changed fixture, mode, stub or helper weaken or change another case that uses it?
4. Is it a repeat of a check that exists already on this head? Name that one.
Report a finding only with a concrete failure: the product edit (file:line) that would go unnoticed, or the run that would fail without a fault. Report everything you find in this round; the budget is small.

Machine: shared with other agents. Reading, in-memory probes and unit tests only (`bun test --timeout 60000 ./<file>`), one test command at a time. Do not run `test:ui`, a build, a type check or captures, no Boat or staging command, no `supabase` command, and nothing that starts or stops the local stack or a server for real. Restore every file you change. Commit, push and post nothing. Start no subagents.

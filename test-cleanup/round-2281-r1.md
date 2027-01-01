Review only, round 1 of at most 3, level 1. First run `git fetch -q origin main t3/1565-back-13 t3/1565-case-list && git checkout --detach 74c26c823aced79806c19944de3bcdc852276c24`. Then read `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md` for the repository's rules and the reply format, and follow that format. That brief is written for pull requests that delete tests; this one brings tests back, so the questions below replace its questions. The change is `git diff $(git merge-base HEAD origin/main) HEAD`.

PR: https://github.com/werk-flow/werkflow-app/pull/2281 (a draft, on purpose). After merged clean-up PRs, a reader found checks whose fault no remaining test catches. This PR brings 17 of them back: component contracts of members and settings, services, WerkFlow KI, jobs, the calendar and the start page (`tests/ui-contracts/`, with their fixtures) and unit tests. `git show origin/t3/1565-case-list:test-cleanup/back-13.md` names each check with its exact fault. The PR body lists them too. No product file changes.

Checks on this head: the PR's `Check` is green (lint, unit tests, type check, build). The changed specs ran whole and passed. The builder saw each check fail with its fault and a variant planted and pass without it.

Ledger: none. New findings start at S1. For each check that comes back:
1. Does it fail on the fault the list names, for the right reason? Or would it also pass over that fault in a realistic variant? Look hard at fixtures: in the sister PRs the most common mistake was a fixture that supplied the value the check then reads, or a fixture that never reaches the product code with the fault. The second: `toBeVisible` passes for a clipped, 1 px or CSS-hidden element when the fixture loads no stylesheet.
2. Can it fail without a fault: a race, a fixed wait, a shared file or process, the machine's load, the environment of CI or a Mac, the date or time zone, the order of tests?
3. Does a changed fixture, mode, stub or helper weaken or change another case that uses it?
4. Is it a repeat of a check that exists already on this head? Name that one.
Report a finding only with a concrete failure: the product edit (file:line) that would go unnoticed, or the run that would fail without a fault. Report everything you find in this round; the budget is small.

Machine: shared with other agents. Reading, in-memory probes and unit tests only (`bun test --timeout 60000 ./<file>`), one test command at a time. Do not run `test:ui`, a build, a type check or captures, no Boat or staging command, and no `supabase` command; judge the component contracts by reading the component, the fixture and the case together. Restore every file you change. Commit, push and post nothing. Start no subagents.

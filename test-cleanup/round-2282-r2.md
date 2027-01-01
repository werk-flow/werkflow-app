Review only, round 2 of at most 3, level 1. First run `git fetch -q origin main t3/1565-back-18 t3/1565-case-list && git checkout --detach 464d3fcc4946081dc9f0a1c79cdebb81348f8dbf`. Then read `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md` for the repository's rules and the reply format, and follow that format. That brief is written for pull requests that delete tests; this one brings tests back, so the questions below replace its questions. The whole change is `git diff $(git merge-base HEAD origin/main) HEAD`. Round 1 read `97abf53174`; the repair is `git diff 97abf53174 HEAD`.

PR: https://github.com/werk-flow/werkflow-app/pull/2282 (a draft, on purpose). After merged clean-up PRs, readers found checks whose fault no remaining test catches. This PR brings 11 of them back, all unit tests. `git show origin/t3/1565-case-list:test-cleanup/back-18.md` names each check with its exact fault. The PR body lists them too. No product file changes.

Checks on this head: the PR's `Check` is green (lint, unit tests, type check, build). The changed unit tests passed. Each repair was seen failing with your exact fault planted and passing without it.

Ledger, answered as fixed by this head; mark each `resolved` or `still open`:
- S1: a title prefix that matches one test only.
- S2: a comment beside an unrelated invocation.
- S3: `--input` before `--method`.

New findings start at S4. For the repair, and for anything serious the earlier rounds missed: does the check fail on its fault for the right reason and on a realistic variant; does a fixture supply the value the check reads, or never reach the product code with the fault; can it fail without a fault (a race, load, CI or a Mac); does a changed fixture weaken another case? Report a finding only with a concrete failure: the product edit (file:line) that would go unnoticed, or the run that would fail without a fault.

Machine: shared with other agents. Reading, in-memory probes and unit tests only (`bun test --timeout 60000 ./<file>`), one test command at a time. Do not run `test:ui`, a build, a type check or captures, no Boat or staging command, no `supabase` command, and nothing that starts or stops the local stack or a server for real. Restore every file you change. Commit, push and post nothing. Start no subagents.

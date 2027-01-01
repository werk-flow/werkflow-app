Review only, round 3 of at most 3 (the last), level 1. First run `git fetch -q origin main t3/1565-back-12 t3/1565-case-list && git checkout --detach 41f5227545a60c2cc80247efb501cb2f8ad29255`. Then read `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md` for the repository's rules and the reply format, and follow that format. That brief is written for pull requests that delete tests; this one brings tests back, so the questions below replace its questions. The whole change is `git diff $(git merge-base HEAD origin/main) HEAD`. Round 2 read `7003c2f62f`; the repair is `git diff 7003c2f62f HEAD`.

PR: https://github.com/werk-flow/werkflow-app/pull/2275 (a draft, on purpose). After merged clean-up PRs, readers found checks whose fault no remaining test catches. This PR brings 25 of them back: component contracts of the working time form, responsibilities, join requests, export, profile, owner's start, requests, on-call week, equipment, service reports and the support queue (`tests/ui-contracts/`, with their fixtures) and unit tests in `lib/ui/`. Working time and responsibilities matter most. `git show origin/t3/1565-case-list:test-cleanup/back-12.md` names each check with its exact fault. The PR body lists them too. No product file changes.

Checks on this head: the PR's `Check` is green (lint, unit tests, type check, build). The repaired contract files ran whole and passed. Each repair was seen failing with your exact fault planted and passing without it.

Ledger, answered as fixed by this head; mark each `resolved` or `still open`:
- S1 and S2 were resolved in round 2.
- S3: a mail note clamped on a phone passed; `service-report-delivery.spec.ts` now measures what its own box cuts off at phone width.
- S4: a transparent sort arrow passed; `table-columns.spec.ts` now asks for the arrow's opacity.

New findings start at S5. For the repair, and for anything serious the earlier rounds missed: does the check fail on its fault for the right reason and on a realistic variant; does a fixture supply the value the check reads, or never reach the product code with the fault; can it fail without a fault (a race, load, CI or a Mac); does a changed fixture weaken another case? Report a finding only with a concrete failure: the product edit (file:line) that would go unnoticed, or the run that would fail without a fault.

Machine: shared with other agents. Reading, in-memory probes and unit tests only (`bun test --timeout 60000 ./<file>`), one test command at a time. Do not run `test:ui`, a build, a type check or captures, no Boat or staging command, and no `supabase` command; judge the component contracts by reading the component, the fixture and the case together. Restore every file you change. Commit, push and post nothing. Start no subagents.

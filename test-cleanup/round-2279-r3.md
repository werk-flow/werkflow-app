Review only, round 3 of at most 3 (the last), level 1. First run `git fetch -q origin main t3/1565-back-14 t3/1565-case-list && git checkout --detach 9dea8e95c82bba13ec151674abcdfa7d44b4f9e8`. Then read `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md` for the repository's rules and the reply format, and follow that format. That brief is written for pull requests that delete tests; this one brings tests back, so the questions below replace its questions. The whole change is `git diff $(git merge-base HEAD origin/main) HEAD`. Round 2 read `8dfea7349e`; the repair is `git diff 8dfea7349e HEAD`.

PR: https://github.com/werk-flow/werkflow-app/pull/2279 (a draft, on purpose). After merged clean-up PRs, readers found checks whose fault no remaining test catches. This PR brings 11 of them back: component contracts of WerkFlow KI, the inventory, the job filters and the customer form (`tests/ui-contracts/`, with their fixtures). `git show origin/t3/1565-case-list:test-cleanup/back-14.md` names each check with its exact fault. The PR body lists them too. No product file changes.

Checks on this head: the PR's `Check` is green (lint, unit tests, type check, build). The two repaired specs ran whole (16 cases). Each repair was seen failing with your exact fault planted and passing without it.

Ledger, answered as fixed by this head; mark each `resolved` or `still open`:
- S1 to S5 were resolved in round 2.
- S6: a kept file could stand with the refused question; `ki-files.spec.ts` now asks for the order of both files and both questions, in the new and in the existing thread.
- S7: a radio with only an ARIA lock could still change the type while the customer saves; `customer-create.spec.ts` now presses it.

New findings start at S8. For the repair, and for anything serious the earlier rounds missed: does the check fail on its fault for the right reason and on a realistic variant; does a fixture supply the value the check reads, or never reach the product code with the fault; can it fail without a fault (a race, load, CI or a Mac); does a changed fixture weaken another case? Report a finding only with a concrete failure: the product edit (file:line) that would go unnoticed, or the run that would fail without a fault.

Machine: shared with other agents. Reading, in-memory probes and unit tests only (`bun test --timeout 60000 ./<file>`), one test command at a time. Do not run `test:ui`, a build, a type check or captures, no Boat or staging command, and no `supabase` command; judge the component contracts by reading the component, the fixture and the case together. Restore every file you change. Commit, push and post nothing. Start no subagents.

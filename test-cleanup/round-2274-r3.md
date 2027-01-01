Review only, round 3 of at most 3 (the last), level 1. First run `git fetch -q origin main t3/1565-back-11 t3/1565-case-list && git checkout --detach 813f5e3b824dda7bc31926903d355667e922e9d9`. Then read `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md` for the repository's rules and the reply format, and follow that format. That brief is written for pull requests that delete tests; this one brings tests back, so the questions below replace its questions. The whole change is `git diff $(git merge-base HEAD origin/main) HEAD`. Round 2 read `235594a02b`; the repair is `git diff 235594a02b HEAD`.

PR: https://github.com/werk-flow/werkflow-app/pull/2274 (a draft, on purpose). After merged clean-up PRs, readers found checks whose fault no remaining test catches. This PR brings 22 of them back: component contracts of offers, jobs, job templates, the wholesaler import and the handover (`tests/ui-contracts/`, with their fixtures) and unit tests in `lib/ui/`. `git show origin/t3/1565-case-list:test-cleanup/back-11.md` names each check with its exact fault. The PR body lists them too. No product file changes.

Checks on this head: the PR's `Check` is green (lint, unit tests, type check, build). Both repaired specs ran whole and passed (7 and 20 cases). Each repair was seen failing with your exact fault planted and passing without it.

Ledger, answered as fixed by this head; mark each `resolved` or `still open`:
- S1, S2 and S4 to S7 were resolved in round 2.
- S3: the fixture now answers with a complete archived detail and renders the real editor dialog; only its server writes are stand-ins. The check reads its title with the version and its name field.
- S8: after closing and reopening, one press of „Vorschau anzeigen“ asks for supplier and files, and nothing is opened a second time.

New findings start at S9. For the repair, and for anything serious the earlier rounds missed: does the check fail on its fault for the right reason and on a realistic variant; does a fixture supply the value the check reads, or never reach the product code with the fault; can it fail without a fault (a race, load, CI or a Mac); does a changed fixture weaken another case? Report a finding only with a concrete failure: the product edit (file:line) that would go unnoticed, or the run that would fail without a fault.

Machine: shared with other agents. Reading, in-memory probes and unit tests only (`bun test --timeout 60000 ./<file>`), one test command at a time. Do not run `test:ui`, a build, a type check or captures, no Boat or staging command, and no `supabase` command; judge the component contracts by reading the component, the fixture and the case together. Restore every file you change. Commit, push and post nothing. Start no subagents.

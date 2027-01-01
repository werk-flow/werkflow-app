Review only, round 3 of at most 3 (the last), level 1. First run `git fetch -q origin main t3/1565-back-13 t3/1565-case-list && git checkout --detach f86fbfed30f6cf233727edfc599b97bfa8e96cd4`. Then read `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md` for the repository's rules and the reply format, and follow that format. That brief is written for pull requests that delete tests; this one brings tests back, so the questions below replace its questions. The whole change is `git diff $(git merge-base HEAD origin/main) HEAD`. Round 2 read `88b6bb5be5`; the repair is `git diff 88b6bb5be5 HEAD`.

PR: https://github.com/werk-flow/werkflow-app/pull/2281 (a draft, on purpose). After merged clean-up PRs, readers found checks whose fault no remaining test catches. This PR brings 17 of them back: component contracts of members and settings, services, WerkFlow KI, jobs, the calendar and the start page (`tests/ui-contracts/`, with their fixtures) and unit tests. `git show origin/t3/1565-case-list:test-cleanup/back-13.md` names each check with its exact fault. The PR body lists them too. No product file changes.

Checks on this head: the PR's `Check` is green (lint, unit tests, type check, build). `ki-panel.spec.ts` ran whole (3 cases). Each repair was seen failing with your exact fault planted and passing without it.

Ledger, answered as fixed by this head; mark each `resolved` or `still open`:
- S1 to S7 were resolved in round 2.
- S8: „Datei anhängen“ could open the photo picker; the check now asks for a PDF in its accepted types.
- S9: the message field could be missing on a phone while a proposal waits; the check now runs at 375 and 1280 px.

New findings start at S10. For the repair, and for anything serious the earlier rounds missed: does the check fail on its fault for the right reason and on a realistic variant; does a fixture supply the value the check reads, or never reach the product code with the fault; can it fail without a fault (a race, load, CI or a Mac); does a changed fixture weaken another case? Report a finding only with a concrete failure: the product edit (file:line) that would go unnoticed, or the run that would fail without a fault.

Machine: shared with other agents. Reading, in-memory probes and unit tests only (`bun test --timeout 60000 ./<file>`), one test command at a time. Do not run `test:ui`, a build, a type check or captures, no Boat or staging command, and no `supabase` command; judge the component contracts by reading the component, the fixture and the case together. Restore every file you change. Commit, push and post nothing. Start no subagents.

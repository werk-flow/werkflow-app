Review only, round 2 of at most 3, level 1. First run `git fetch -q origin main t3/1565-sets-b t3/1565-case-list && git checkout --detach 7246a610f01c03bc08159e5abd1d485d7a8cdd7f`. Then read `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md` and follow it: its questions, its limits and its reply format.

PR: https://github.com/werk-flow/werkflow-app/pull/2273 (a draft, on purpose). It removes eleven sets of review pictures whose feature reviews ended, and adds the last facts they alone checked to journeys that run anyway. #2257 (merged) brought the other facts. The PR body names what goes, what comes and the accepted losses. The sister PR #2257 passed the same review.

Round 1 read `3f7c5274df`; the repair is `git diff 3f7c5274df HEAD`.

Ledger, answered as fixed by this head; mark each `resolved` or `still open`:
- S1: `offer-skonto-boundaries.ts` asserts that the sent revision 2 keeps its own frozen tiers and revision 1 has none.
- S2: a fixture state without material, time or extra work, and a check that the charging basis still shows.
- S3: both first Textbaustein searches must ask for offset 0.
- S4: two remembered changes are seeded and both are asserted.
- S5: the job opens with a waiting basket and no material, and then gets material.

Each was seen failing with your exact fault planted and passing without it. `billing-review.spec.ts` (45 cases) and `office-job-recovery.spec.ts` ran whole and passed; `Check` is green on this head.

New findings start at S6. Questions beside the brief's own:
1. Does each repair catch its fault and every close variant of it, and can it fail without a fault?
2. Did a changed fixture weaken another kept check?
3. Is there still a fact of a removed set with a consequence for a user that no remaining test checks?

Machine: reading, in-memory probes and unit tests only.

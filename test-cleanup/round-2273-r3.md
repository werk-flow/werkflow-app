Review only, round 3 of at most 3 (the last), level 1. First run `git fetch -q origin main t3/1565-sets-b t3/1565-case-list && git checkout --detach d37e1d464f18b69c4884e1628a54e93243ce3f6f`. Then read `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md` and follow it: its questions, its limits and its reply format.

PR: https://github.com/werk-flow/werkflow-app/pull/2273 (a draft, on purpose). It removes eleven sets of review pictures whose feature reviews ended, and adds the last facts they alone checked to journeys that run anyway. #2257 (merged) brought the other facts. The PR body names what goes, what comes and the accepted losses. The sister PR #2257 passed the same review.

Round 2 read `7246a610f0`; the repair is `git diff 7246a610f0 HEAD`.

Ledger. S1 to S5 were resolved in round 2. S6 to S10 are answered as fixed by this head; mark each `resolved` or `still open`:
- S6: `offer-skonto-boundaries.ts` renders the real `OfferPage` of a sent offer with two revisions and asserts the whole awaited `sent` prop of `OfferRecord`: the newest revision's content, its two frozen tiers and the organization.
- S7: `billing-charging-basis-boundaries.ts` has a job „nach Aufwand“ without material, time or steps; `readBillingReview` must answer its basis version with empty lists.
- S8: both Textbaustein searches must ask in the caller's organization.
- S9: a third waiting change stands for the same document as the replacement; all three must come back in order.
- S10: the standalone job page without an order or material must pass its waiting basket on.

Each was seen failing with your exact fault planted and passing without it; the five unit test files pass and `Check` is green on this head.

New findings start at S11. Questions beside the brief's own:
1. Does each repair catch its fault and every close variant of it, and can it fail without a fault?
2. Did a changed fixture weaken another kept check?
3. Is there still a fact of a removed set with a consequence for a user that no remaining test checks, also where a reader test and a dialog or section test run apart and the page between them is unchecked?

Machine: reading, in-memory probes and unit tests only.

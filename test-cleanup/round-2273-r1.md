Review only, round 1 of at most 3, level 1. First run `git fetch -q origin main t3/1565-sets-b t3/1565-case-list && git checkout --detach 3f7c5274dfe89e784fabdd22e7f2edd7a5644ef8`. Then read `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md` and follow it: its questions, its limits and its reply format.

PR: https://github.com/werk-flow/werkflow-app/pull/2273 (a draft, on purpose). It removes eleven sets of review pictures whose feature reviews ended, and adds the last facts they alone checked to journeys that run anyway. #2257 (merged) brought the other facts. The PR body names what goes, what comes and the accepted losses. The sister PR #2257 passed the same review.

Ledger: none. New findings start at S1. Questions beside the brief's own:
1. Pick from each removed set the facts with a consequence for a user. Does a named remaining test on this head check each one, on the same width and role where that matters?
2. Do the new steps in `e5.spec.ts`, `e2a-extras.spec.ts` and `company/screens.ts` fail for the right reason, and can they fail without a fault (a race, load, the order of tests)?
3. Is a removed seed stage, view kind, baseline key or fixture argument still needed by a remaining set, audit or script?

Proof already done: `Check` is green on this head. Each new step was seen red with its fault planted on a local server, and green without it. Machine: reading, in-memory probes and unit tests only.

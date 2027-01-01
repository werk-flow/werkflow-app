Review only, round 4, level 1. The budget was three rounds; the owner approved this one extra round. First run `git fetch -q origin main t3/1565-sets-b t3/1565-case-list && git checkout --detach 60b9dcf6e5cb7060bdab5433cb1989d6302cc491`. Then read these three files:

1. `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md`: the original brief. Follow its questions, its limits and its reply format.
2. `git show origin/t3/1565-case-list:test-cleanup/round-2273-r1.md` (and `-r2.md`, `-r3.md`): what each earlier round was asked.
3. `git show origin/t3/1565-case-list:test-cleanup/round-2273-findings.md`: every finding of the three rounds with its proof, in the reviewers' own words.

PR: https://github.com/werk-flow/werkflow-app/pull/2273 (a draft until you are done). It removes eleven sets of review pictures whose feature reviews ended, and adds the last facts they alone checked to journeys that run anyway. #2257 (merged) brought the other facts. The PR body names what goes, what comes and the accepted losses. The whole diff is `git diff $(git merge-base origin/main HEAD)..HEAD`.

Round 3 read `d37e1d464f`. Nobody but the author has read what follows it: `git diff d37e1d464f HEAD`, five files. `a45d6970e4` repairs the findings. `60b9dcf6e5` repairs a doubled table look-up the first one brought into `lib/testing/fixtures/in-memory-admin.ts`; `Check` had caught it.

**The main question: is every check these picture sets alone made, above all the ones about money, still made by a test that stays?**

Answer it set by set, not by sampling. Each removed file is on `origin/main` under `tests/audit/support/acceptance-sets/`: `annahme-skonto-tier-2026-12-04.ts`, `app-shell-2026-12-16.ts`, `billing-charging-basis-2026-12-04.ts`, `deposit-prefill-2026-12-10.ts`, `ids-basket-takeover-2026-12-11.ts`, `interaction-feedback-2026-12-12.ts`, `ki-memory-2026-12-04.ts`, `ki-offer-draft-2026-12-04.ts`, `ki-organization-memory-2026-12-10.ts`, `order-extras-2026-12-03.ts`, `textbausteine-2026-12-04.ts`. Start with the ones that show money: Skonto, billing basis, deposit, offer draft, extras, text blocks and the IDS basket.

- For each `required` text, role, state and press check in a set, and each value its seed had to carry from the database to the screen, name the staying test that fails when it is wrong. Open that test and follow the whole path: reader, page, the components between, and the dialog or section. The earlier rounds found most gaps where a reader test and a dialog test each pass and nothing checks the component between them.
- A test that supplies the checked value itself is no cover for the step before it.
- A fact about money counts as lost even if the PR body lists it as accepted. For the other accepted losses the brief's rule stands.

Ledger. S1 to S8 and S10 were resolved in rounds 2 and 3. These are answered as fixed by this head; mark each `resolved` or `still open`:
- S9: the in-memory database gets an opt-in `sortedTable(rows)` that honors `.order`; the waiting proposals stand in shuffled order and must come back sorted.
- S11: `offer-skonto-boundaries.ts` renders the record's real next step and checks the revision `OfferAcceptanceStep` receives, with its frozen tiers.
- S12: `organization-knowledge.spec.ts` shows two proposals for the same document and expects both changes.
- S13: the real personal and organization readers must return their kept versions, manually written and restored ones too.
- S14: the stored tool item goes through `rowFromItem`, and its pending memory approval and its changes must survive.

Each was seen failing with its fault planted and passing without it. `Check` is green on this head.

New findings start at S15. Questions beside the main one:
1. Does each repair catch its fault and every close variant, and can it fail without a fault?
2. Did `sortedTable` or another changed fixture weaken a kept check?

Machine: reading, in-memory probes and unit tests only.

Reply in the brief's format. After the ledger add one line per removed set: `<set>: nothing lost`, with the staying tests that carry its money facts, or `<set>: S<n>`. Approve only if no check about money is lost and no blocker or should is open.

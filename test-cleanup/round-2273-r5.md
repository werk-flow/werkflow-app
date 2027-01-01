Review only, round 5, level 1. Short and narrow. The owner approved this one last round; there is no further one. First run `git fetch -q origin main t3/1565-sets-b t3/1565-case-list && git checkout --detach b3392a5da2aa65af80d3216d094f84c71f984492`. Then read:

1. `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md`: the original brief. Follow its limits and its reply format.
2. `git show origin/t3/1565-case-list:test-cleanup/round-2273-findings.md` and `…/round-2273-r4-findings.md`: every finding of the four earlier rounds, with proof.

PR: https://github.com/werk-flow/werkflow-app/pull/2273 (a draft until you are done).

**What changed since round 4 (`60b9dcf6e5`):** the four commits below. The branch has also merged `origin/main`, so read the PR's whole change with `git diff origin/main...HEAD` and single commits with `git show`.
- `233156011f` and `638075d2f0` add the checks for S15 to S20, in five unit fixtures.
- `a8cc7aaece` puts two picture sets back for good, by the owner's decision: `billing-charging-basis` and `deposit-prefill`. So S15, S16 and S17 no longer depend on the new checks. Only look whether those two sets and their seeds work as on `origin/main` (one unused choice, `'keine'`, was left out of the seed).
- `b3392a5da2` follows `main`'s new invoice draft in the S17 check and shortens one sentence in a doc. Out of scope.

**Scope: three removed sets only.** Each is on `origin/main` under `tests/audit/support/acceptance-sets/`: `textbausteine-2026-12-04.ts`, `ki-memory-2026-12-04.ts`, `ki-organization-memory-2026-12-10.ts`. Round 4 found nothing lost in the other six; do not read them again.

**Main question: is every check these three sets alone made still made by a test that stays?** Go capture by capture: role, state, seeded value, required text and press. For each, name the staying test that fails when it is wrong, open it, and follow the whole path: database read, page, the components between, and the dialog or section. Two patterns hid most earlier gaps:
- a reader test and a dialog test each pass, and nothing checks the component between them, or the test supplies the checked value itself;
- the first state (no note, no template) or the second role was only in the picture set.

`textbausteine` also shows prices: a lost check about a price is a blocker.

Ledger, answered as fixed; mark each `resolved` or `still open`:
- S18: `text-block-boundaries.ts` compares the whole returned option, name and body, for both kinds.
- S19: `ai-memory-action-boundaries.ts` opens the personal note for every role without a row, expects the empty editable note, and checks that the page hands it to the editor.
- S20: the same file reads and renders the organization page as admin and Büro, with the replaced text of the waiting proposals.

Check for each repair that it catches its fault and every close variant, and cannot fail without a fault. New findings start at S21; report every one now.

Machine: reading, in-memory probes and unit tests only.

After the ledger add one line per set: `<set>: nothing lost`, with the staying tests that carry it, or `<set>: S<n>`. Approve only if no blocker or should is open.

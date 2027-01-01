# Checks that come back, part 8 (from the Astra re-reads)

Old cases: the state before the PR is the parent of its merge commit.

## #2185, old state `237dbb994d^`

- D1 `lib/testing/staging/runs.test.ts` "a run id names its UTC minute and six hex digits, and refuses less randomness". Fault: `lib/testing/staging/runs.ts:13-15`, strip `T` but keep the slice: 16:00 UTC reads `6000` and still matches `RUN_ID`.
- D2 same file, "an invited member gets Resend's simulated delivery address, one per run and role". Fault: `runs.ts:38-43`, the employee address label becomes `field`: cleanup no longer finds employee accounts created earlier. Assert literal addresses, not ones built by the helper.
- D3 same file, "the app's one refusal for recorded working time retires the run". Fault: `runs.ts:141`, `refusals.indexOf(RETIRE_REASON) > 0` rejects the only valid refusal.
- D4 `tests/ui-contracts/accounting-settings.spec.ts` "an account stays in its disclosure after a successful save and refresh": only the assertion on a single invalid account. Fault: `lib/settings/accounting.ts:121-126`, errors indexed by the sorted display position give account 5's error to account 6. The refresh fixture supplies `4321` itself, so the refresh half stays away.
- D5 `tests/ui-contracts/lifecycle-transition.spec.ts` "route metadata of a cancelled legacy job shows the work state, not the legacy status". Fault: `components/auftraege/job-status.ts:18-20`, archived jobs grouped under the completion label: a cancelled job reads as finished.

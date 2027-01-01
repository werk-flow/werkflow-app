# Checks that come back, part 8 (from the Astra re-reads)

Old cases: the state before the PR is the parent of its merge commit.

## #2185, old state `237dbb994d^`

- D1 `lib/testing/staging/runs.test.ts` "a run id names its UTC minute and six hex digits, and refuses less randomness". Fault: `lib/testing/staging/runs.ts:13-15`, strip `T` but keep the slice: 16:00 UTC reads `6000` and still matches `RUN_ID`.
- D2 same file, "an invited member gets Resend's simulated delivery address, one per run and role". Fault: `runs.ts:38-43`, the employee address label becomes `field`: cleanup no longer finds employee accounts created earlier. Assert literal addresses, not ones built by the helper.
- D3 same file, "the app's one refusal for recorded working time retires the run". Fault: `runs.ts:141`, `refusals.indexOf(RETIRE_REASON) > 0` rejects the only valid refusal.
- D4 `tests/ui-contracts/accounting-settings.spec.ts` "an account stays in its disclosure after a successful save and refresh": only the assertion on a single invalid account. Fault: `lib/settings/accounting.ts:121-126`, errors indexed by the sorted display position give account 5's error to account 6. The refresh fixture supplies `4321` itself, so the refresh half stays away.
- D5 `tests/ui-contracts/lifecycle-transition.spec.ts` "route metadata of a cancelled legacy job shows the work state, not the legacy status". Fault: `components/auftraege/job-status.ts:18-20`, archived jobs grouped under the completion label: a cancelled job reads as finished.

## #2154, old state `54f5c0731c^`

Line numbers are those of `54f5c0731c`; the product code may have moved since.

- D6 `tests/ui-contracts/customer-conditions.spec.ts` "discounts and an own price share their rows on desktop and stack on phones": only that an empty discount field (Anfahrt) is offered. Fault: `components/kunden/client-condition-dialog.tsx:164`, fields filtered to those with a value.
- D7 `customer-create.spec.ts` "an invalid invoice email marks and focuses its field without saving". Fault: `components/kunden/create-client-dialog.tsx:149`, the check waits for `hasAttemptedSubmit`, so the FIRST submission sends the invalid address. Assert that nothing was sent and the field has focus.
- D8 `customer-further-request.spec.ts` "a link whose request was taken back opens with the same words". Fault: `components/fotos/link-outcome.tsx:49`, the sentence about an unsent answer stands outside the `unsent.trim()` guard: a first visitor reads that their answer was not sent.
- D9 `calendar-board.spec.ts` "a confirmed drop offers Undo, which writes the inverse and reports its own failure": the inverse of a drop on ANOTHER day. Fault: `lib/calendar/job-changes.ts:83`, `plannedDate` restored only together with `durationDays`. A unit test is enough if it runs the real function with a span that has no `durationDays`.
- D10 `calendar-board-exit.spec.ts` "in the exit week a visit on a hatched day stays in the leaver’s row, warned, and the day reads overbooked". Fault: `components/kalender/board/board-row.tsx:95`, visits after the exit date skipped.
- D11 `calendar-board.spec.ts` "a stationary touch long-press shows the current card label and Escape cancels". Fault: `components/kalender/board/board-row-card.tsx:126`, touch pointer-down ignored on a scheduled card.
- D12 `calendar-board.spec.ts` "a week reveals today even when the previous view left a scroll offset". Fault: `components/shared/calendar-grid.tsx:95`, any nonzero `scrollLeft` is kept.
- D13 `calendar-personal-week.spec.ts` "the compact personal week keeps the only row at its loading position with role, hours and keyboard navigation": only the employee's own `0/8 Std.`. Fault: `board-row.tsx:163`, planned capacity for managers only.
- D14 `calendar-day-loading.spec.ts` "employee day keeps its loading geometry on 2026-12-19 in light": only the words of an employee's Saturday ("Kein Arbeitstag"). Fault: `components/kalender/day-view/day-view-list.tsx:117`, `null` passed for the personal status.
- D15 `calendar-day-visit-loading.spec.ts` "the personal phone day reserves the first visit at 375 in light": only that the visit shows. Fault: `components/kalender/calendar-body.tsx:390`, the personal week's missing-row handling applied to the day; an employee assigned by user id without a board row loses the visit.
- D16 `calendar-day.spec.ts` "every day card names a person who left, on the timeline, in the all-day tray and on a phone": only the hover on the short card's warning. Fault: `components/shared/calendar-visit.tsx:175`, the warning icon ignores pointer events.
- D17 `calendar-month.spec.ts` "at 768 the locked visit leaves room for its title and overflow still shows job numbers": only the visible job number in the overflow popover. Fault: `components/shared/calendar-month.tsx:208`, `compact` passed to the full popover cards.
- D18 `calendar-month.spec.ts` "the time range fits at 1280 and gives way to the name at 768": only the employee's name on a recorded time block. Fault: `components/kalender/month-view/month-view.tsx:104`, the name lookup keyed by employee record id.
- D19 `calendar-month.spec.ts` "the phone day list keeps a 44 px recorded hour at a 14 px default font": only that an EMPLOYEE sees their recorded hour (`Arbeit … 08:00`) after opening the day from the month. Fault: `components/kalender/day-view/day-view.tsx:80`, entries passed on for managers only.

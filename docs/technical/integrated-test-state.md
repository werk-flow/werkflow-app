# Integrated test state

Read this page when you choose a fixture date, compute a date-dependent expectation, or keep a page stable during a browser step. [testing.md](testing.md) owns every other testing rule.

No test consumes another test's state. A large fixture that several tests of one world read is seed-or-reuse: each test calls the helper, and the first call seeds it (`ensureTypicalProfile` in `tests/audit/support/performance-profile.ts`).

## Seed the state a test needs

- Derive every identity from the run id. Read app-assigned values, such as a job number or an invite code, back from the database inside the same test.
- Derive count expectations from the database at run time. A hardcoded count holds in one execution mode only.
- Address records by their run-scoped identity, and scope each locator to the exact row or section. A spec with fixed names never reuses a name for a different meaning.

## Choose fixture dates

A fact under a uniqueness constraint collides when two tests of one world pick the same date, such as `employment_conditions` and `work_schedules` versions or closure days.

- Claim an audit date through `ownedBerlinDateAtOffset()` in `tests/golden/support/date-ownership.ts`. It throws outside the spec's window. `AUDIT_DATE_WINDOWS` owns the windows and throws at import when two overlap.
- Register a new group's window in `AUDIT_DATE_WINDOWS` when the slice starts. Take the next free offsets.
- A visit that must appear in the manager dispatch panel uses `dispatchOverviewBerlinDateAtOffset()`.
- Days a week view must show whole use `ownedBerlinWeekAtOffset()`. It returns the first Monday on or after the offset, so the week holds the same days on every run weekday, and it throws unless the spec owns all seven.
- A fixture that drops a card on a person's row uses `ownedBerlinWorkdayAtOffset()`. It returns the first Monday-to-Friday date on or after the offset, because the calendar refuses that drop on a weekend.
- A later test in a file never reuses an effective-date key an earlier test owns. Assess the dependent business action on the new date.
- An ordinary manual time entry uses a past date, with times clear of the file's other entries. An entry later today is still in the future during an early run.
- Avoid a fixture date on a DST switch unless the test is about DST.
- A month view ends with the week of the month's last day, so a month that ends on a Sunday hides the next day. A drag onto the next day takes its offsets from `monthDragOffsets()`.

## Compute date-dependent expectations

Never write date logic by hand in a spec; it drifts in holiday weeks and on weekends.

- Read schedules, conditions and holiday calendar through `getTargetContextForRecord` in `tests/golden/support/db/vacation.ts`. Compute vacation days and weekly targets with `lib/vacation/balance` and `lib/personnel/targets`.
- The own vacation balance shows the business year only. A condition it must count takes its date through `businessYearOffset()`, and the expected counter follows the year of the requested day (`countVacationDaysByYear`).
- Resolve every daily-target assertion through `resolveDailyTarget`. On a weekend day without a schedule, the dashboard shows no working day instead of a target.

## Keep the page stable during a step

- Locate a row again after every mutation that renders it again. A Realtime refresh detaches the node a saved locator holds.
- Do not open or select a control whose value is already correct. A router refresh can detach an option between the open and the click.
- Before you test an action on a stale view, call `freezeLiveUpdates` (`tests/golden/support/live.ts`). Otherwise the test races the app's Realtime and `visibilitychange` repair.
- The document can hold a hidden second copy of the content. A lookup by text, label, placeholder, test id or selector matches it too, so a strict step fails on two elements only when the timing puts the copy there.
  - **After a load.** React streams each Suspense boundary into a hidden container at the end of `body` and reveals it in a batch up to 300 ms later. If an update reaches the boundary first, both the client and streamed copies exist until the reveal. Test fixtures and `openPage` wait for the reveal on `goto` and `reload` (`tests/golden/support/streamed-content.ts`). A container that never reveals fails with its id and text. Open additional test pages through `openPage`. Lint restricts `newPage` and `createRolePage` to the page factories and measured openings. Use visible lookups when a click starts a document load.
  - **In a lab step.** Lab pages wait for the reveal on setup loads. To measure a document load, pass `navigateTo` and a visible readiness marker to `recordLabStep`. The recorder waits for the reveal after it captures timing and counts.
  - **After a navigation inside the app.** With `cacheComponents`, Next.js keeps the routes a session left mounted and hidden inside `main`. No wait removes them.
- Look up on the whole page only what is shown: by role, inside a located region narrower than `main`, or with `.filter({ visible: true })`. `playwright-spec/visible-page-lookup` refuses any other lookup. It covers the kept routes and a document load that a click starts. An absence check reads every node, through `textInDom` or `expectGone`.

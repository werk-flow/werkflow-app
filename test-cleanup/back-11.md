# Checks that come back, part 11 (from the Astra re-reads of #2225 and later parts)

Old state: the parent of the merge commit named per group. Specs lie in `tests/ui-contracts/`.

From #2225 (`d743e50f78`):

- G1 `offers.spec.ts` "a failed offer list keeps its tools and hides the create button until it loads": only that the search stays usable after a failed read. Fault: `components/angebote/offers-content.tsx:192` passes `search` only when `page` exists. The kept case `„Angebot anlegen“ is busy while the offers load…` already opens the failed list, so one assertion there is enough. Also decide whether that the create button is gone over a failed list needs its own line (`{!page && <PageActionUnavailable />}`).
- G2 `offers.spec.ts` "a preview closed during its digest or after it showed leaves no blob URL behind": a closed preview revokes every URL it made, both when it closes before the PDF is there and after it was shown. Fault: `components/shared/pdf-frame.tsx:84` loses the revocation on unmount. The URL would keep opening a customer's details and prices in that browser.

From #2256 (`98a16d8682`), unit tests in `lib/ui/`; the reader planted each fault and every kept test passed:

- H1 `job-material-take.test.tsx` "a field worker is never offered a supplier search". Fault: `components/inventar/job-material-item-picker.tsx:137` uses the office's placeholder for everyone, though a field worker's catalog has no supplier names. No match would read as no stock.
- H2 `member-status-visibility.test.tsx` "an invited address may break before its „@“ and stays one text, in the table and on the phone": the fixture needs an address with a dot before the „@“ again. Fault: `components/mitarbeiter/invitations-table.tsx:57` offers breaks at dots and drops the dots.
- H3 `request-header-badges.test.tsx` "status ${status} and urgency render inside one wrap group": the rows for converted, attached and closed requests, with a check of the text „Hoch“. Fault: `components/anfragen/request-badges.tsx:56` shows the urgency only for open requests.

Not coming back: `until-page-leaves.test.ts` "untilPageLeaves does not settle while the page leaves…". The kept `tests/ui-contracts/wait-line.spec.ts` "a press that left the page stays pending until then, and is free again after Back" drives the same gate.

From #2168 (`fba0a7b51f`; old state `fba0a7b51f^`). Found by reading only, so plant each fault before a check returns:

- I1 `work-invoice-from-remaining.spec.ts` "ordinary feedback replaces a hidden notice without showing its exit copy and survives navigation". Fault: `components/ui/banner.tsx:269` lets the new banner inherit the page of the one it replaces, so the office's save confirmation is hidden and shows on the invoice instead. The two kept cases that come closest never replace the hidden warning with ordinary feedback.
- I2 `work-artifact-customer-decision.spec.ts` "a cleared „Bezug zum Kunden“ is marked and focused, and nothing is sent", for a decision without a signature. Fault: `components/auftraege/artifacts/use-work-artifact-customer-actions.ts:101` asks for the relationship only when a signature file exists. The kept case always chooses an image.
- I3 `worker-start.spec.ts` "a confirmed clock waits for the matching day before showing the site and visit action": today's hours of a shift that began on an earlier day. Fault: `components/dashboard/worker-start-clock.ts:36` takes the day from `clockInTime` instead of `fetchedAt`.
- I4 `worker-start.spec.ts` "one project link stays above the phone clock, moves into the desktop panel and leaves on expiry": no Route and no Anrufen for a place without an address. Fault: `components/dashboard/worker-start-current.tsx:24` falls back to a map link built from `place`.
- I5 `worker-start.spec.ts` "the own open Aufgaben show their count and lead to the Aufgaben": the count follows a change after the page is there. Fault: `components/dashboard/worker-start.tsx:71` keeps the first count in local state.
- I6 `work-handover.spec.ts` "a first-opened handover shows the checks, the Übergabevermerk and the release before any draft exists". Fault: `components/auftraege/handover/work-handover-release-review.tsx:183` shows the release only once `packageVersion > 0`.
- I7 `work-artifact-report.spec.ts` "a refused draft focuses the first invalid field on the screen, a year before 1900 included": the invalid Aufmaßort is marked. Fault: `components/auftraege/artifacts/work-artifact-kind-fields.tsx:175` drops `fieldState('measurementLocation')`.
- I8 `wholesaler-import.spec.ts` "a delivery the browser cannot read says why and sends nothing": the German sentence. Fault: `components/inventar/use-wholesaler-import.ts:105` returns the reader's raw failure code.
- I9 `wholesaler-import.spec.ts` "closing the preview drops it on the server": closing with Escape. Fault: `components/inventar/wholesaler-import-dialog.tsx:374` passes the parent's `onOpenChange` on directly, so the next opening can show and confirm the previous supplier's prices.
- I10 `wholesaler-import.spec.ts` "the phone preview keeps the delivery warning and lets the office choose other files without confirming": only the warning at phone width. Fault: `components/inventar/wholesaler-import-dialog.tsx:377` takes the shared `form` size, which hides the description on a phone.
- I11 `wholesaler-import.spec.ts` "capture uebertragen at 375 px, light": only the count while the first request is still held. Fault: `components/inventar/use-wholesaler-import.ts:121` counts a part before its answer.
- I12 `worker-job-list.spec.ts` "a project keeps its dates and team in the list and aligns with jobs at 375 px": a project whose jobs are not loaded yet can still be opened on the phone. Fault: `components/auftraege/list/unified-auftraege-mobile-cards.tsx:152` shows the toggle only when `entry.childJobs.length > 0`.
- I13 `work-templates.spec.ts` "template counts overlap for a published draft and follow the target, description search and reset": the count in the header follows the search. Fault: `components/arbeitsvorlagen/work-templates-content.tsx:220` counts the unfiltered list.
- I14 `work-templates.spec.ts` "at 320 px each status fits beside its name and the target stays below": only that an archived template is called archived. Fault: `components/arbeitsvorlagen/work-templates-content.tsx:411` shows the version's status without the archive.
- I15 `work-templates.spec.ts` "desktop Öffnen appears on row hover and keyboard focus and opens exactly once": Tab reaches Öffnen. Fault: `components/arbeitsvorlagen/template-list-frame.tsx:216` takes the button out of the tab order.
- I16 `work-templates.spec.ts` "Öffnen is available without hover and keeps restore separate": an archived template can be opened. Fault: `components/arbeitsvorlagen/work-templates-content.tsx:407` guards `open` against archived templates.

From #2251 (`e849f3c6cb`), a round of captures that no longer runs at phone width:

- J1 capture `employee-auftraege-jobNumber-dialog-field-artifact-photo-375-light`: on a phone a worker can continue a report that is stored on the device and has no photo yet. Fault: `components/auftraege/artifacts/device-draft-list.tsx:346` hides `Bearbeiten` below `md` while `photoCount === 0`. The component contract that reopens a text-only draft loads no stylesheet, so it cannot see this. One visible `Bearbeiten` at 375 px with the real stylesheet is enough; find the kept case that reaches a stored draft most cheaply.

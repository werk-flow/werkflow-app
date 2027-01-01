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

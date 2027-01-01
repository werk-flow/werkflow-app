# Checks that come back, part 11 (from the Astra re-reads of #2225 and later parts)

Old state: the parent of the merge commit named per group. Specs lie in `tests/ui-contracts/`.

From #2225 (`d743e50f78`):

- G1 `offers.spec.ts` "a failed offer list keeps its tools and hides the create button until it loads": only that the search stays usable after a failed read. Fault: `components/angebote/offers-content.tsx:192` passes `search` only when `page` exists. The kept case `„Angebot anlegen“ is busy while the offers load…` already opens the failed list, so one assertion there is enough. Also decide whether that the create button is gone over a failed list needs its own line (`{!page && <PageActionUnavailable />}`).
- G2 `offers.spec.ts` "a preview closed during its digest or after it showed leaves no blob URL behind": a closed preview revokes every URL it made, both when it closes before the PDF is there and after it was shown. Fault: `components/shared/pdf-frame.tsx:84` loses the revocation on unmount. The URL would keep opening a customer's details and prices in that browser.

# The ten checks that come back after #2213

A second come-back reader followed each fault below through the code. It passes every check that stayed.
The old cases stand in `git show fb7af5c5ac^:<file>`, all in `tests/ui-contracts/`.
Invoices, payments and open amounts are protected: doubt keeps the check.

| n | File | Old case | Fault to catch |
| --- | --- | --- | --- |
| C1 | `invoice-editor.spec.ts` | the customer and work links show the registry outline on keyboard focus | `components/rechnungen/invoice-fact-link.tsx:17`: `tabIndex={-1}`, so the keyboard no longer reaches the customer and the job of an issued invoice |
| C2 | `invoice-editor.spec.ts` | on a phone the amount keeps the ordinary release rows at their loading height | `components/rechnungen/release-queue-rows.tsx:69`: the phone list keeps only invoices with reasons, so ordinary invoices are released without being visible |
| C3 | `invoice-editor.spec.ts` | a payment row and the balance hold their loading height | `components/rechnungen/invoice-payments.tsx:129`: the due date goes once `paidCents` is above 0, while money is still open |
| C4 | `invoice-editor.spec.ts` | the issued `${entry}` dialog keeps keyboard focus and axe at `${width}` | `invoice-payments.tsx:54`: `onPayment` is guarded by an existing receipt, so a partly paid invoice takes no second payment. Plant a break of the dialog's keyboard focus too |
| C5 | `open-items.spec.ts` | at `${width}` px the loading page holds every place | `components/rechnungen/open-items-parts.tsx:112`: `loading={!figures}` goes, so four totals of 0 € show before the balances arrive |
| C6 | `open-items.spec.ts` | payment and refund controls keep phone touch targets when the open dialog narrows | `components/rechnungen/open-item-payment.tsx:256`: Nachlass is disabled when the rest equals the agreed Skonto. Second fault: the refund dialog of a cancelled invoice disappears or loses its typed values when the window narrows under 48rem (`open-item-offset.tsx`) |
| C7 | `open-items.spec.ts` | payment at `${width}`: the agreed rest, one write on double click and the same retry after refusal (was shortened) | `open-item-payment.tsx:253`: the explanation of the agreed Skonto shows on the phone only, so percentage, deadline and 119 € are missing on tablet and desktop |
| C8 | `tick-without-page.spec.ts` | the job page's refresh gate asks for the next page only after the last one | `hooks/use-realtime-router-refresh.ts:122`: checklist events during a pending page render are dropped, so the other facts of the job stay old |
| C9 | `tick-without-page.spec.ts` | a page rendered between two list reads brings no step back that the second one dropped | `components/auftraege/instructions/use-job-instruction-item-list.ts:125`: compared with `Date.parse`, which loses the microseconds, so an older instruction replaces a newer one |
| C10 | `tick-without-page.spec.ts` | a refused tick refreshes no page | `components/auftraege/instructions/job-instruction-row-actions.ts:99`: the `toggle_failed` message waits for the list read, so a refused tick disappears without a word when that read hangs |

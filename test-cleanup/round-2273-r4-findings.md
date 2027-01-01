# Round 4 on #2273, head 60b9dcf6e5, in the reviewer's words

VERDICT: CHANGES

S9: resolved  
S11: resolved  
S12: resolved  
S13: resolved  
S14: resolved

The five repairs address their reported faults. I found no weakening of existing checks through `sortedTable`. All 32 focused unit tests passed on the unchanged head.

### Removed sets

| Set | Verdict and remaining coverage |
|---|---|
| annahme-skonto-tier | Nothing lost. `offer-skonto-boundaries.ts` checks the frozen tiers reaching the acceptance step. `offers.spec.ts` checks validation, focus, selected tier and explicit no-tier submission. `offer-boundaries.ts`, `office-job-record-failure.ts`, `work-orders-adjustments.test.tsx` and `offer_acceptance_skonto_tier.sql` cover the recorded and converted choices. |
| billing-charging-basis | **S15, S16.** The remaining calculations, excessive amount validation, effort review and omitted-time cases are covered. |
| deposit-prefill | **S17.** Stored amounts and editor behavior have separate coverage. |
| ki-offer-draft | Nothing lost. `e5.spec.ts`, `ai-offer-draft.ts` and `offers.spec.ts` cover the unpriced draft, refinement, retained manual prices, cancellation and failed first response. |
| order-extras | Nothing lost. `e2a-extras.spec.ts`, `office-job-recovery.spec.ts`, `work-orders-changes.test.tsx` and `office-job-record-failure.ts` cover pricing, totals, effective dates, missing-price validation, release and employee visibility. |
| textbausteine | **S18.** The insertion, copied text, pricing and validation checks remain. |
| ids-basket-takeover | Nothing lost. `ids-basket-boundaries.ts`, `office-job-record-failure.ts`, `office-job-recovery.spec.ts`, `inventory-ids-basket.spec.ts`, `inventory-movements.spec.ts` and the company audit cover the waiting basket, takeover, price authority, material and discard. |
| app-shell | Nothing lost. `sidebar.spec.ts`, the company audit and acceptance rounds exercise the role-specific navigation and phone drawer. |
| interaction-feedback | Nothing lost beyond the accepted loading appearance. `a7-einsaetze.spec.ts`, the work dialog openers and `lifecycle-completion-gates.spec.ts` exercise the dispatch and completion actions. |
| ki-memory | **S19.** |
| ki-organization-memory | **S20.** |

### New findings

**S15 [blocker]** [billing-charging-basis-boundaries.ts:421](/home/tamay/.t3/worktrees/werkflow-app/t3-fec4920b-410a2c6716f91db0/lib/testing/fixtures/billing-charging-basis-boundaries.ts:421) A €480 fixed-price job before its first billing step → the reader can return no fixed-price row. The untouched fixture uses `nach_aufwand`. The contract supplies its own fixed-price review. Fix: read a fresh fixed-price job and assert the €480 price and zero previously billed amounts.

Proof: `bun -e` in-memory mutation of `festpreisSource` at [billing-reads.ts:559](/home/tamay/.t3/worktrees/werkflow-app/t3-fec4920b-410a2c6716f91db0/lib/orders/billing-reads.ts:559):

```ts
if (basis.kind !== 'festpreis' || !steps.length) return null;
```

All four billing fixtures passed. Adding the first-review assertion produced `first Festpreis null` and failed with `undefined` versus `48000`. The unchanged reader returned `48000`.

**S16 [blocker]** [office-job-record-failure.ts:250](/home/tamay/.t3/worktrees/werkflow-app/t3-fec4920b-410a2c6716f91db0/lib/testing/fixtures/office-job-record-failure.ts:250) A job without an offer has a saved €480 basis → both billing actions can disappear while the price remains visible. The page fixture stops at the dynamically loaded section's props. The contract mounts the inner section directly. Fix: render `JobChargingBasisSection` with the page's actual props and assert both actions.

Proof: `bun -e` replacing the inner section in [job-order-sections.tsx:39](/home/tamay/.t3/worktrees/werkflow-app/t3-fec4920b-410a2c6716f91db0/components/auftraege/job-detail/job-order-sections.tsx:39) with:

```tsx
<WorkChargingBasisSection
  {...shown}
  order={shown.bases !== 'failed' && shown.bases.versions.length
    ? 'present'
    : shown.order}
/>
```

The retained fixture passed. Rendering the actual wrapper produced `fixed price true review false bill false`. The unchanged wrapper produced three `true` values. The removed set explicitly asserted both “Abrechnung prüfen” and “Alles Offene abrechnen”.

**S17 [blocker]** [invoice-boundaries.ts:396](/home/tamay/.t3/worktrees/werkflow-app/t3-fec4920b-410a2c6716f91db0/lib/testing/fixtures/invoice-boundaries.ts:396) A blank or prefilled deposit invoice → the draft can lose its entire position editor. The retained page assertion ends at `InvoiceDraft`, while the editor contract supplies its own invoice. Fix: follow the actual draft region through to `InvoiceEditor` and verify the forwarded invoice and lines for both variants and office roles.

Proof: `bun -e` guarding the editor at [invoice-draft.tsx:52](/home/tamay/.t3/worktrees/werkflow-app/t3-fec4920b-410a2c6716f91db0/components/rechnungen/invoice-draft.tsx:52):

```tsx
{invoice.kind !== 'anzahlungsrechnung' && (
  <InvoiceEditor invoice={invoice} action={draftActionOf(role, release)} />
)}
```

The retained fixture passed. Traversing the draft's real main region produced `stored lines 0 editor false` and `stored lines 1 editor false`. Both were `true` without the mutation. The removed set required “Positionen” in both states.

**S18 [should]** [text-block-boundaries.ts:87](/home/tamay/.t3/worktrees/werkflow-app/t3-fec4920b-410a2c6716f91db0/lib/testing/fixtures/text-block-boundaries.ts:87) Searching saved introduction or position templates → the picker can display the body twice and omit the template name, preventing reliable identification. The retained reader checks only the description. Fix: assert the returned option label and description for both kinds.

Proof: `bun -e` changing `label: row.name` to `label: row.body` at [option-records.ts:285](/home/tamay/.t3/worktrees/werkflow-app/t3-fec4920b-410a2c6716f91db0/lib/jobs/option-records.ts:285) produced:

```text
einleitung Brenner reinigen. Brenner reinigen.
position Brenner reinigen. Brenner reinigen.
kept fixture passed
```

The contract provides `label: 'Wartung'` itself. The removed set selected each option by its stored name.

**S19 [should]** [ai-memory-action-boundaries.ts:210](/home/tamay/.t3/worktrees/werkflow-app/t3-fec4920b-410a2c6716f91db0/lib/testing/fixtures/ai-memory-action-boundaries.ts:210) An employee with KI enabled opens their first personal note → the reader can fail and leave the employee without an editor. The retained reader fixture starts with existing versions. Fix: assert the actual employee reader returns an empty editable note when no row exists.

Proof: `bun -e` replacing `.maybeSingle()` with `.single()` at [person-memory.ts:62](/home/tamay/.t3/worktrees/werkflow-app/t3-fec4920b-410a2c6716f91db0/lib/ai/memory/person-memory.ts:62) left the fixture green. The added employee probe returned `PGRST116` and `employee empty load_failed` instead of `{ content: '', version: 0, versions: [] }`. This loses the ability to create a note, beyond the accepted empty-state caption.

**S20 [should]** [ai-memory-action-boundaries.ts:196](/home/tamay/.t3/worktrees/werkflow-app/t3-fec4920b-410a2c6716f91db0/lib/testing/fixtures/ai-memory-action-boundaries.ts:196) A Büro user follows a pending organization knowledge approval → the reader can refuse the page. The retained reader assertion runs as admin. The contract supplies its own proposals. Fix: exercise the real page reader as Büro and require the replacement proposal, including its previous text.

Proof: `bun -e` adding `if (ctx.role !== 'admin') return 'load_failed';` to [organization-memory.ts:76](/home/tamay/.t3/worktrees/werkflow-app/t3-fec4920b-410a2c6716f91db0/lib/ai/memory/organization-memory.ts:76) left the fixture green. The Büro probe printed `buero load_failed`. Without the mutation it returned the three proposals, including `Vor Ort Schuhe aus.` as the replaced text.

All mutations ran in memory. The worktree remains clean. Component contracts were inspected only, as required.

PR https://github.com/werk-flow/werkflow-app/pull/2273, head 60b9dcf6e5cb7060bdab5433cb1989d6302cc491, checks 7 passed, 15 skipped, reviews draft with zero unresolved threads.

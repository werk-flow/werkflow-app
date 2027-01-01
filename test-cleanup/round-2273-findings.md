
## Round 1, the reviewer's own text

Delegated task "Astra round 1: #2273 last deletion set" [completed] (…3-r1):
VERDICT: CHANGES

S1 [blocker] [annahme-skonto-tier-2026-12-04.ts:82](/home/tamay/.t3/worktrees/werkflow-app/t3-a5d19d1d-4002d072d8790b20/tests/audit/support/acceptance-sets/annahme-skonto-tier-2026-12-04.ts:82) A sent revision has two Skonto tiers → dropping them from `readSentRevision` removes the required picker and leaves the office unable to record acceptance. The remaining component contract supplies its own tiers. Fix: Render a sent offer with two frozen tiers in `offer-boundaries.ts` and assert the resolved `OfferRecord.sent.skontoTiers`.

Proof: In-memory Bun mutation `skontoTiers: skontoTiers.data` → `skontoTiers: []`. Existing offer, decision and acceptance-document boundaries passed. The added assertion `assert.deepEqual(sentProps.skontoTiers, tiers)` failed with `actual: [], expected: [two tiers]`. The unchanged reader returned both tiers.

S2 [blocker] [billing-charging-basis-2026-12-04.ts:116](/home/tamay/.t3/worktrees/werkflow-app/t3-a5d19d1d-4002d072d8790b20/tests/audit/support/acceptance-sets/billing-charging-basis-2026-12-04.ts:116) A job billed by effort has no material or approved time yet → a guard requiring billable rows can incorrectly show „Noch kein Auftragsumfang“. The replacement inherits `material: [pipe]`, so it misses the empty branch. Fix: Add an empty-material variant of the existing billing review contract.

Proof: In-memory Bun probe of `stepState` with `review.orders.length || review.festpreis || (review.chargingBasis && (review.material.length || review.time.length))`. The existing fixture returned `ready StepForm`. The deleted fixture returned `empty Noch kein Auftragsumfang`. `assert.deepEqual(results, ["ready","ready"])` failed with `actual: ["ready","empty"]`.

S3 [should] [textbausteine-2026-12-04.ts:99](/home/tamay/.t3/worktrees/werkflow-app/t3-a5d19d1d-4002d072d8790b20/tests/audit/support/acceptance-sets/textbausteine-2026-12-04.ts:99) An exact search has one matching text block → an off-by-one offset skips it, preventing insertion. The replacement RPC fixture ignores pagination. Fix: Assert `p_offset === 0` for both initial searches in `text-block-boundaries.ts`.

Proof: In-memory Bun mutation `p_offset: input.offset + 1`. Existing text-block boundaries passed. Applying the RPC offset to the single matching row produced `einleitung offset 1 options 0` and `position offset 1 options 0`. The assertion failed with `actual: [0,0], expected: [1,1]`.

S4 [should] [ki-organization-memory-2026-12-10.ts:34](/home/tamay/.t3/worktrees/werkflow-app/t3-a5d19d1d-4002d072d8790b20/tests/audit/support/acceptance-sets/ki-organization-memory-2026-12-10.ts:34) Two rules proposals await review → truncating the settings read to one hides the replacement and its removed instruction. The remaining reader fixture supplies one proposal, and the company screen checks only the first addition. Fix: Seed both proposals in the reader fixture and assert both changes survive.

Proof: In-memory Bun mutation `.limit(MAX_PROPOSALS + 1)` → `.limit(1)`. Existing memory boundaries passed. With both proposals, output was `add visible true replacement visible false`. `assert.equal(data.proposals.length, 2)` failed with `actual: 1, expected: 2`.

S5 [should] [ids-basket-takeover-2026-12-11.ts:59](/home/tamay/.t3/worktrees/werkflow-app/t3-a5d19d1d-4002d072d8790b20/tests/audit/support/acceptance-sets/ids-basket-takeover-2026-12-11.ts:59) A new job has a waiting IDS basket and no material lines → accidentally gating the basket link on the material count hides the takeover action. The remaining office-job contract always supplies a planned material line. Fix: Exercise its waiting basket with `materialLines: []`.

Proof: In-memory Bun render of `jobMaterialsHeader` replacing `waitingIdsBaskets.length > 0` with `lineCount > 0`. Output was `changed lines 1 link true` and `changed lines 0 link false`. The assertion failed with `actual: [true,false], expected: [true,true]`.

PR https://github.com/werk-flow/werkflow-app/pull/2273, head 3f7c5274dfe89e784fabdd22e7f2edd7a5644ef8, checks 7 passed, 15 skipped, reviews draft with zero unresolved threads.

## Round 2, the reviewer's own text

Delegated task "Astra round 2: #2273 finished picture sets go" [completed] (…3-r2):
VERDICT: CHANGES

S1: resolved  
S2: resolved  
S3: resolved  
S4: resolved  
S5: resolved

S6 [should] `lib/testing/fixtures/offer-skonto-boundaries.ts:251` A sent offer with two frozen tiers → the page can discard both before opening Annahme. The reader and dialog tests operate independently. Fix: render the sent offer through `OfferPage` and assert the tiers in `OfferRecord`’s awaited `sent` prop.  
Proof: In-memory mutation of `readAwaitedRevision` to return `{ content: sent.content, skontoTiers: [], organizationId }`. Existing `offer-boundaries` passed. The added probe failed with `tiers passed to record 0`, expected two. Without the mutation it passed.

S7 [should] `tests/ui-contracts/billing-review-boundaries.tsx:299` A job with a saved basis but no consumption or previous steps → the server can skip reading its basis and show „Noch kein Auftragsumfang“. The contract supplies the basis directly. Fix: exercise this state through `readBillingReview` in `billing-charging-basis-boundaries.ts`.  
Proof: In-memory mutation of `readBaseline` to return null when `!row.material.length && !row.time.length && !row.steps.length`. All four billing boundary fixtures passed. The empty-job probe failed with `First read null 0 0`, expected `{ kind: 'nach_aufwand', version: 1 }`. It passed without the mutation.

S8 [should] `lib/testing/fixtures/text-block-boundaries.ts:82` An office member searches for an existing Textbaustein → passing the member ID as the organization ID returns no matches. The stub supplies the result regardless. Fix: assert `p_organization_id === ORGANIZATION_A` for both searches.  
Proof: In-memory mutation to `p_organization_id: context.userId` passed the existing fixture. The additional assertion failed with actual `30000000-0000-4000-8000-000000000001`, expected `20000000-0000-4000-8000-00000000000a`.

S9 [should] `lib/testing/fixtures/ai-memory-action-boundaries.ts:149` Two pending changes to `regeln`, an addition followed by a replacement → keeping only the first proposal per document hides the replacement. Both replacement fixtures use different documents. The company screen checks only the first addition. Fix: assert both changes to the same document, as the deleted fixture seeded them.  
Proof: In-memory mutation `if (waiting.some(p => p.document === row.document)) continue` passed the existing fixture. The same-document probe failed with `two rules: [ null ]` and `AssertionError: Entfällt: missing`. Without the mutation it returned `[ null, "Vor Ort Schuhe aus." ]`.

S10 [should] `tests/ui-contracts/office-job-page-boundaries.tsx:149` A standalone job without an accepted offer or material has a waiting IDS basket → the page can hide it because the job has no order. Both retained basket checks use an ordered job. Fix: add the basket to a standalone job without `job_orders` in the real page fixture and assert its link data.  
Proof: In-memory mutation `waitingIdsBaskets={result.orders?.job ? result.waitingIdsBaskets : []}` passed `office-job-record-failure`. The standalone-job probe failed with `bare job [] []`, expected basket ID `6b000000-0000-4000-8000-000000000025`. It passed without the mutation.

PR https://github.com/werk-flow/werkflow-app/pull/2273, head 7246a610f01c03bc08159e5abd1d485d7a8cdd7f, checks green, round 2 changes requested.

## Round 3, the reviewer's own text

Delegated task "Astra round 3: #2273 removed screen sets" [completed] (…3-r3):
VERDICT: CHANGES

S6: resolved  
S7: resolved  
S8: resolved  
S9: still open  
S10: resolved

S9 [nit] [ai-memory-action-boundaries.ts:163](/home/tamay/.t3/worktrees/werkflow-app/t3-815e65a4-c22830cfbfd9dced/lib/testing/fixtures/ai-memory-action-boundaries.ts:163) All three proposals are checked, but the fixture supplies them in the expected order and the in-memory database ignores ordering for list reads. Reversing the expiry order still passes. Fix: Exercise ordering with an order-aware stand-in and shuffled input.

Proof: `bun -e` with an in-memory substitution of `.order('expires_at', { ascending: false })` in the reader printed `descending: fixture passed`.

S11 [should] [offer-skonto-boundaries.ts:303](/home/tamay/.t3/worktrees/werkflow-app/t3-815e65a4-c22830cfbfd9dced/lib/testing/fixtures/offer-skonto-boundaries.ts:303) A sent offer with two frozen tiers can reach the acceptance dialog without either tier. The new assertion stops at `OfferRecord`, and the dialog contract supplies its own tiers directly to `OfferAcceptanceStep`. The removed capture exercised the intervening component. Fix: Render the record's actual next step and check the revision received by `OfferAcceptanceStep`. Give the revisions distinct, nonempty content too.

Proof: `bun -e` with a Bun loader substituting `sent={{...awaited, skontoTiers: []}}` at [offer-next-step.tsx:19](/home/tamay/.t3/worktrees/werkflow-app/t3-815e65a4-c22830cfbfd9dced/components/angebote/offer-next-step.tsx:19) printed `fixture passed`, `OfferRecord.sent tiers 2`, `rendered step ...tiers=0`. The unchanged render produced `tiers=2`.

S12 [should] [ai-memory-action-boundaries.ts:163](/home/tamay/.t3/worktrees/werkflow-app/t3-815e65a4-c22830cfbfd9dced/lib/testing/fixtures/ai-memory-action-boundaries.ts:163) Two pending changes to `regeln` can reach the reader but only the first can reach the reviewer. The component contract uses different documents, and the company capture checks only the first addition. The removed capture required the second change's `Entfällt:` line. Fix: Check the replacement text already seeded in the company capture, or render two proposals for the same document in the component contract.

Proof: `bun -e` rendering `Proposals` with `proposals.filter((p,i) => proposals.findIndex(q => q.document === p.document) === i).map(...)` printed `betrieb + regeln { first: true, replacement: true, decisions: 2 }` and `regeln + regeln { first: true, replacement: false, decisions: 1 }`. The unchanged render returned both decisions in both cases.

S13 [should] [ai-memory-action-boundaries.ts:134](/home/tamay/.t3/worktrees/werkflow-app/t3-815e65a4-c22830cfbfd9dced/lib/testing/fixtures/ai-memory-action-boundaries.ts:134) A person with three manually saved notes can lose every restore action while the current note remains visible. The surviving UI contracts supply their own version history. The removed personal-memory capture required the history section, which disappears when the reader drops those versions. Fix: Assert that the real personal and organization readers return their kept versions, including manually written and restored versions.

Proof: `bun -e` substituting `'manual'` for `'person'` in [person-memory.ts:26](/home/tamay/.t3/worktrees/werkflow-app/t3-815e65a4-c22830cfbfd9dced/lib/ai/memory/person-memory.ts:26) printed `fixture passed`, then `Fassung 3 versions 0 restorable 0` for the personal note and `Fassung 3 versions 1 restorable 0` for the restored organization document. Both unchanged reads returned `versions 3 restorable 2`.

S14 [should] [ai-tool-boundaries.ts:254](/home/tamay/.t3/worktrees/werkflow-app/t3-815e65a4-c22830cfbfd9dced/lib/testing/fixtures/ai-tool-boundaries.ts:254) A stored personal-memory proposal can disappear from the reopened conversation. The tool fixture checks its stored body, and the panel contract injects an already parsed card. The removed capture loaded the stored conversation. Fix: Pass the stored tool item through `rowFromItem` and assert that its pending memory approval and both changes survive.

Proof: `bun -e` narrowing the approval-kind schema at [thread-rows.ts:64](/home/tamay/.t3/worktrees/werkflow-app/t3-815e65a4-c22830cfbfd9dced/lib/ai/thread-rows.ts:64) to `z.enum(['goods_receipt']).optional()` printed `stored memory parsed null` twice and `fixture passed`. The unchanged reader printed `stored memory parsed memory` twice.

All eight focused unit tests passed on the unchanged head. The worktree remains clean.

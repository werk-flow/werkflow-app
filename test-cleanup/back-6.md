# The 24 checks that come back after #2249 and #2250

Two come-back readers planted each fault below. It passes every check that stayed. Old cases stand in
`git show <old base>:<file>`. "Whole" means: restore the old case word for word.

## A. Component contracts of #2249 (old base `ff602ea4d0`), in `tests/ui-contracts/`

| n | File | Old case | Fault to catch |
| --- | --- | --- | --- |
| A1 | `document-office-job-files.spec.ts` | a project keeps its job files in order without a second disclosure | `components/dokumente/contextual-documents-section.tsx:213`: photos filtered out of ungrouped job files, so an employee no longer sees the installation evidence |
| A2 | `lifecycle-office-step.spec.ts` | office readiness counts only assessed successes, keeps distinct warnings and leaves history visible | `components/auftraege/lifecycle/work-lifecycle-status.tsx:177`: several warnings kept only for material, so the scheduling conflict of Team Süd is hidden |
| A3 | `lifecycle-job-record.spec.ts` | the standalone office record holds its header, next action, readiness and visit in place as it loads | `components/auftraege/job-detail/job-record.tsx:118`: every positive visit count is treated as several visits |
| A4 | `lifecycle-job-record.spec.ts` | the project office record holds its header, next action, readiness and visit in place as it loads | `job-record.tsx:133`: "Ganztägig" instead of 08:30 for several visits; the shortened case checks only the date |
| A5 | `lifecycle-job-record.spec.ts` | long office job details expand without moving the next step on arrival in light | `components/shared/record-title.tsx:71`: `onPointerUp` instead of `onClick`, so a keyboard cannot expand a cut title |
| A6 | `lifecycle-job-record.spec.ts` | a failed refresh retains the last project lead until a new read succeeds | `components/auftraege/job-detail/job-record-facts.tsx:131`: the failure panel whenever `lead === 'failed'`, so the known lead's name is lost |
| A7 | `office-project-page.spec.ts` | the next step updates when another session completes the last job | `components/auftraege/lifecycle/work-lifecycle-card.tsx:279`: execution state reused while target id and execution version match |
| A8 | `office-project-page.spec.ts` | an outdated Übergabe stays below and is no next step until its retry succeeds | `components/auftraege/project-detail/office-project-content.tsx:58`: good reads keyed by package id and failed ones by project id, so the last draft is lost |
| A9 | `office-project-page.spec.ts` | an outdated Arbeitsstand recommends no Übergabe until its retry succeeds | `office-project-content.tsx:78`: the handover's freshness is used when a handover exists, so a review link stays after the lifecycle read failed |
| A10 | `office-project-page.spec.ts` | a released Übergabe leaves no next step and stays open to look at | `components/auftraege/handover/work-handover-section.tsx:46`: link hidden when `currentReleaseId` exists |
| A11 | `office-project-page.spec.ts` | the project and each job keep their photos in one group, and an employee their plain list | `contextual-documents-section.tsx:213`: the first job's documents under every expanded group |
| A12 | `office-project-page.spec.ts` | a cancelled project offers no next execution step and no order from a shop | `components/auftraege/project-detail/project-detail-manager-sections.tsx:66`: cancellation ignored when inherited material groups exist |

## B. Unit tests of #2250 (old base `dffd1ad9f9`), in `lib/ui/`

| n | File | What comes back | Fault to catch |
| --- | --- | --- | --- |
| B1 | `ai-markdown.test.tsx` | whole: "the Markdown subset renders as structure", in place of "a numbered list goes on with the number the answer gives"; the readability case stays | `components/shared/ai-markdown.tsx`: `<li>` becomes `<p>`; and the numbering is lost |
| B2 | `board-search-hides-visits.test.ts` | whole: "an empty search never offers the reset" | `use-plantafel-model.ts`: `preferences.search.trim() !== ''` removed; plant it with a team filter that leaves no visible visit |
| B3 | `bulk-bar.test.tsx` | whole: "the selection and its placeholder keep count, actions and clear in order" | no action is rendered when there is only one |
| B4 | `calendar-read-error.test.tsx` | `'members_failed'` back in the list of kinds | its message is lost |
| B5 | `chat-page.test.tsx` | whole: "loading a chat keeps the reading column, the composer and the way to a new chat without offering a send" | the link to a new chat is missing with `start={false}` |
| B6 | `client-next-steps.test.tsx` | the last line of "a parked job shows its reason before the date, and alone without one": `expect(shownDates({}, { ...plannedJob, plannedDate: null })[0]).toBe('—');` | `record.parkingReason ? undefined : display.missing` inverted or dropped |
| B7 | `date-segments.test.ts` | whole: "returns undefined when a segment is below 1" | the lower bound of day, month or year is dropped |
| B8 | `empty-state.test.tsx` | whole: "a done region offers no step" | a finished region shows a button |
| B9 | `field-contracts.test.tsx` | whole: "a form label keeps „(optional)“ in its name and draws it as secondary text" | the word is lost from the label |
| B10 | `field-contracts.test.tsx` | the old title "an empty quantity in a form shows a 0 it does not hold" and `expect(input).toContain('placeholder="0"');` | the placeholder is lost |
| B11 | `interaction-lint.test.ts` | the source line with `const loadEditor = () => import('./edit-dialog'); const Edit = dynamic(loadEditor, …)` | `.at(-1)` instead of `[0]` |
| B12 | `interaction-lint.test.ts` | whole: "a local function shadowing a loader is not a lazy import" | the shadowed name counts as lazy |

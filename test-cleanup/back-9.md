# Checks that come back, part 9 (from the Astra re-reads)

Old cases: the state before the PR is the parent of its merge commit. Line numbers are those of `origin/main` at about `4780089dc7`; the product code may have moved since. Specs lie in `tests/ui-contracts/` unless a folder is named.

## #2156, old state `05f24c238e^`

- E1 `time-approval-heading.spec.ts` "the padded heading at 375 px keeps its height and keyboard actions with 1 pending": only that one lone session offers no bulk action. Fault: `components/zeiterfassung/pending-approvals-header.tsx:41`, `sessions.length > 1` becomes `> 0`.
- E2 `time-approval-echo.spec.ts` "the own review's echo before its answer is read as before". Fault: `components/zeiterfassung/pending-approvals.tsx:270`, `time_entries` events suppressed while a review is pending: the queue stays stale. Open PR #2222 changes this spec: add a few lines only.
- E3 `time-account-adjustment.spec.ts` "each field error describes its control". Fault: `components/zeiterfassung/time-account-settings-forms.tsx:171`, an explicit `aria-describedby` overrides the field's own error description.
- E4 `time-periods.spec.ts` "periods open by month and keep the preparation button in place at 375": only that phone placeholder rows are no links. Fault: `time-period-list.tsx:94` drops `loading` from them, so focusable `#` links with invented data appear.
- E5 `time-period-record.spec.ts` "the month keeps its header, next step and groups in place at 1280": only that the rejection button can be reached. Fault: `time-period-finding-decision-form.tsx:86` hides the secondary rejection button from `md` up.
- E6 `time-history-arrival.spec.ts` "buero history at 768 px shows 2 corrections in full above entries that appear in place": only that the review actions of a correction can be reached at 768. Fault: `time-correction-requests-card.tsx:173` hides them from `md` up.
- E7 `time-entry-history.spec.ts` "the two correction buttons keep their targets beside each other with 15 px pencils": only that a phone offers the correction of the end as well. Fault: `entry-history-activities.tsx:92`, the end action gets `hidden md:block`.
- E8 `task-sections.spec.ts` "a handover keeps the job number separate on an id link and never shows an empty title": only the link of a job whose project row is missing. Fault: `lib/attention/handover-tasks.ts:92-101` treats `!projectNumbers.has(job.project_id)` as a standalone job. A unit case with a missing parent row is the cheapest form.
- E9 `textbausteine.spec.ts` "a Textbaustein appears once when its page read lands before the save answer at 375px": only that an active entry has its menu on a phone. Fault: `components/angebote/textbausteine/textbausteine-table.tsx:65` renders the phone menu for archived entries only.
- E10 `textbausteine.spec.ts` "from 1536 px the preview shows the whole text with its line breaks and gives the focus back": only that the preview shows the whole text. Fault: `textbaustein-list-preview.tsx:22` shows the first paragraph only.

## #2208 (merge commit: `git log origin/main --grep '(#2208)' --format=%H -1`, old state its parent)

- E11 `incoming-record.spec.ts` "the incoming loading frame holds an approvable structured PDF at ${width}": only that a new upload has its history row. Fault: `components/rechnungen/incoming/history.tsx:16` filters registration events.
- E12 `accounting-months.spec.ts` "at 375 the tabs stay in place with one outstanding month or none": only that the first open month shows when no export exists yet. Fault: `components/rechnungen/accounting-months-content.tsx:52` treats "no export" as an empty list.
- E13 `calendar.spec.ts` "reconnecting with a time event still covers the entire gap". Fault: `lib/realtime/read-cause.ts:50`, an ordinary row change replaces a queued join hint. The kept unit test supplies `reconnect`, while `lib/realtime/channel-subscription.ts:55` emits `join`. A unit test with the real hint is enough.
- E14 `calendar.spec.ts` "reconnect does not treat a failed read as coverage of missed updates". Fault: `components/kalender/use-calendar-range-data.ts:524` suppresses automatic full reads for an unavailable window.
- E15 `calendar.spec.ts` "a reconnect supersedes a held read that started before the channel recovered". Fault: `use-calendar-range-data.ts:314` omits `invalidatedAt` until the first coverage commits.
- E16 `client-relations.spec.ts` "changing a missing contact site to ${choice} clears its refusal". Faults: `components/kunden/client-contact-dialog.tsx:227` clears every error on a name edit; `:150` clears the site error for `Keiner` only, so a valid other site stays marked invalid.
- E17 `client-relations.spec.ts` "the role list closes with an outlined action and has no form to submit": only that `Schließen` closes the list. Fault: `components/kunden/client-site-roles-dialog.tsx:432` reuses `setDraft(null)`.
- E18 `lib/testing/native-fingerprint-workflows.test.ts` "a rerun replaces its own artifact, so one result is left": only that the result is uploaded as the raw file its reader expects. Fault: `.github/workflows/native-fingerprint.yml:135` loses `archive: false`.

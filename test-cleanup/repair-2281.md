# Repair the findings of a review on a PR that brings checks back

You are the builder for 2281 (https://github.com/werk-flow/werkflow-app/pull/2281), branch `t3/1565-back-13`. It brings back
checks that a merged clean-up had deleted although nothing else caught their fault. A reviewer found 7 that still pass
over a realistic variant of the fault. Do the work yourself, without subagents.

Read `git show origin/t3/1565-case-list:test-cleanup/fix-brief.md` first. Its sections "Set up", "Check and push" and
"Report" apply, and its "Fix each finding" too, with these changes:

- There is no old case to weigh: strengthen the check that came back. `git show
  origin/t3/1565-case-list:test-cleanup/back-13.md` names each check with its fault.
- Plant exactly the edit the reviewer names and see the strengthened case fail for that reason. Take it out and see it pass.
- After that, plant two further ways in which a user loses the same thing, and make the check catch them where one
  assertion can: hidden by CSS at 375 px or on a desktop, `opacity-0`, clipped by its own box, clipped by a parent box,
  `aria-hidden`, a button that is there and does nothing. Prefer doing what the user does (press, type, scroll with the
  wheel) over reading the markup.
- `toBeVisible` passes for CSS-hidden elements unless the fixture loads `{ stylesheet: true }`, and for clipped and
  transparent ones always. `toBeInViewport({ ratio: 1 })` sees clipping by a parent, scroll size minus client size sees
  clipping by the own box. A role query sees `aria-hidden`.
- No `as` assertions (only `as const`), no `page.locator('body')`, no unscoped `page.getByText(...)`, no sleep, no own
  timeout, no unused import or local. A changed fixture must leave every other spec that uses it green: run those too.
- A finding may be wrong. Reject it with a reason from the code if another test on this head catches the named edit.
- Leave the PR text alone.
- In the report, skip the part about the PR body's list lines.

## The findings, verbatim from the reviewer

- S1 `lib/ui/member-status-visibility.test.tsx:170` M1. The test supplies all tab values itself. Reading only the first value in the live directory opens Teams and hides the invitation for `?tab=teams&tab=teams`. Fix: restore the repeated query beside the existing component case for an unknown tab. Edit: `directory-filters.tsx:30` becomes `directoryTab([useSearchParams().get('tab') ?? ''])`.
- S2 `tests/ui-contracts/member-role-boundaries.tsx:91` M2. The fixture supplies the full name itself, so an administrator can still get a confirmation with the first name only. Fix: assert the exact employee name in the existing personnel invitation journey, or mount the record's real invitation path. Edit: `personnel-record-detail-content.tsx:86` becomes `personName={record.firstName ?? name}`. The journey at `tests/golden/support/steps/personnel.ts:491` accepts `/Zugang für .* einladen/`. Prefer the component contract; if only the journey can prove it, change the journey, say that you could not run it, and the lead runs it.
- S3 `tests/ui-contracts/leistungen.spec.ts:190` M4. A search field of the loading state with another name accepts input that disappears when the catalog mounts. Fix: look for any editable search field in the loading toolbar, whatever its name. Edit: in `catalog-skeleton.tsx:74` keep local state `useState('')` and pass `search={{ ...copy.search, label: 'Suche', value: query, onChange: setQuery }}`.
- S4 `tests/ui-contracts/ki-panel.spec.ts:55` M6. The fixture with an open proposal loads no stylesheet, so a CSS-hidden composer passes. Fix: load the stylesheet, press „Ändern“ and verify that the field takes focus and text. Edit: `ki-chat.tsx:389` becomes `composer: waiting && !wideStart ? <div className="hidden">{composer}</div> : composer`.
- S5 `tests/ui-contracts/ki-panel.spec.ts:76` M7. A visible attachment button can lose its menu, so a phone user can attach nothing. Fix: press „Anhängen“ and check that both menu items appear. Edit: remove the `DropdownMenuTrigger` wrapper at `ki-composer-parts.tsx:92-96` and keep its button.
- S6 `lib/ui/ki-rows.test.ts:90` M10. The formatter can keep the query while the rendered standalone search loses it. Fix: assert the full search result in a rendered standalone row. Edit: `ki-rows.tsx:126` becomes `text={singleToolLine(row).split(" · nach ")[0] ?? ""}`.
- S7 `tests/ui-contracts/office-start.spec.ts:353` N4. Scrolling by script can show tasks a user cannot reach in a short desktop window. Fix: scroll with the wheel over the task pane and verify that the last task becomes fully visible. Edit: add `2xl:overflow-hidden` to the grid at `list-panes.tsx:66`.

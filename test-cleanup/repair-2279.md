# Repair the findings of a review on a PR that brings checks back

You are the builder for 2279 (https://github.com/werk-flow/werkflow-app/pull/2279), branch `t3/1565-back-14`. It brings back
checks that a merged clean-up had deleted although nothing else caught their fault. A reviewer found 5 that still pass
over a realistic variant of the fault. Do the work yourself, without subagents.

Read `git show origin/t3/1565-case-list:test-cleanup/fix-brief.md` first. Its sections "Set up", "Check and push" and
"Report" apply, and its "Fix each finding" too, with these changes:

- There is no old case to weigh: strengthen the check that came back. `git show
  origin/t3/1565-case-list:test-cleanup/back-14.md` names each check with its fault.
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

- S1 `tests/ui-contracts/ki-files.spec.ts:515` O4 restores only the file-count case. Three files totaling 26,214,399 bytes plus a refused 2,048-byte removal can exceed 25 MB and prevent sending. Fix: restore the original total-size row beside the count row. Edit: `components/ki/ki-attachments.tsx:78` becomes `const held = readAttachments(target); if (held.length < AI_UPLOAD_LIMITS.maxFilesPerMessage) writeAttachments(target, [...held, file]); else restoreAttachments(target, [file]);`.
- S2 `tests/ui-contracts/ki-approval.spec.ts:219` O1 checks the receipt only at 900 px. A phone user could approve stock without seeing its warehouse or delivery note. Fix: check the receipt's definitions at 375 px with the stylesheet. Edit: `components/ki/ki-approval-card.tsx:276` becomes `<div className="max-md:hidden"><KiValues approval={approval} /></div>`.
- S3 `tests/ui-contracts/ki-files.spec.ts:435` O2 counts file names in unstyled list items. Fix: load the stylesheet after the reload and assert that both file names are visible, beside their uniqueness. Edit: `components/ki/ki-file-card.tsx:76` becomes `<p className="hidden truncate text-sm font-medium lg:block">{file.name}</p>`.
- S4 `tests/ui-contracts/inventory-movements.spec.ts:72` O5 passes when the desktop booking time is clipped. Fix: verify that the rendered time fits its visible container. Edit: `components/inventar/inventory-movements-view.tsx:183`, wrap the formatted time in `<span className="block w-20 truncate">`.
- S5 `tests/ui-contracts/inventory-list.spec.ts:74` O6 passes when assistive technology loses the basket's own notice beside two identical retries. Fix: check that the basket notice appears in the status region's accessibility tree. Edit: `components/shared/stale-region.tsx:65` becomes `<p aria-hidden="true" className="min-w-0">{notice}</p>`.

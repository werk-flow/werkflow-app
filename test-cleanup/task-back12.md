You are the builder of a come-back PR in the public repo werk-flow/werkflow-app. The merged clean-up PRs #2169, #2155 and #2158 removed or shortened component contracts about joining a company, the data export, responsibilities, the profile, the owner's start page, requests, service lists, the support queue and some shared controls. A second reader then found, by reading only, 26 faults that no remaining test seems to catch. You check each claim with the fault planted and bring back what is really missing.

Other agents use this machine too; wait when it is busy rather than running two heavy commands side by side.

Setup, in your own worktree (wait for `.t3/setup-done`, or run `bun scripts/setup-worktree.ts`):
1. `git fetch -q origin main t3/1565-case-list`, then `git checkout --detach origin/main`. Your base is that commit; it contains the merged clean-up.
2. Read the list: `git show origin/t3/1565-case-list:test-cleanup/back-12.md` (rows K1 to K12, L1 to L12, M14 and M15). Then read `git show origin/t3/1565-case-list:test-cleanup/fix-brief.md`: its parts "Fix each finding" and "Check and push" apply, with the changes below. Read `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md` for the rule on what stays.

How to bring a check back:
- First plant the fault and run the kept cases the row's area has (the whole spec file, plus the unit tests of the changed function). If a kept case already fails on the fault, bring nothing back for that row and name the case.
- The fault decides the form. Many old cases measured pixels beside the thing that matters. Bring back the smallest functional check that catches the fault: a value is shown, a control is reachable, nothing was sent, a list is read again. Prefer a unit test when it runs the real function with the real input shape; otherwise add the check to a case that stays where that case already reaches the state; otherwise restore the old case, without the pixel, color and theme parts. A width returns only when the fault needs it.
- Never let the fixture supply the value the check then reads. That was the most common mistake in these PRs.
- Restored fixtures, modes and helpers: take them from the old state named in the list, and only what a case uses.
- `expectHeldWrite(page, ...kinds)` lists all calls so far: a second save needs the kind twice.
- Other merged PRs changed these files since. Keep everything they added. Open PR #2109 changes `service-report-delivery` files: keep a needed change there to a few added lines and change nothing else in them.
- For every row that comes back: the check fails with the fault planted, for that reason, and passes without it. Try one realistic variant of the fault as well. A row without this proof is not done.
- Work in this order: M14, M15 and K3 to K7 first (working time and who approves it), then K1 and K2, then the rest. If a check that comes back fails on today's `main` without any planted fault, and it is not a mistake of the check, stop, keep the red output, and put it at the top of your report: that is a real fault in the product.
- Open PR #2238 changes `lazy-dialog` files: keep a needed change there to a few added lines.
- Change only tests and their fixtures. Every other case stays as it is.

Machine: the owner's MacBook, shared with other agents. One heavy command at a time; `test:ui` and lint in the background. Name a contract file exactly: `bun run test:ui /<name>.spec.ts -g "<title>"`, then each changed spec once as a whole. macOS has no `timeout` command. Set `TMPDIR` to a real path (`export TMPDIR=$(cd "$TMPDIR" && pwd -P)`) before unit tests. A case that only fails with "Test timeout of 15000ms exceeded" failed from load: repeat it once. No Next build, no full type check, no captures, no Boat run, no staging command (`bun run staging:*`), no `supabase` command.

Rules that `bun test` does not show but `Check` refuses: no `as X` assertion in tests (only `as const`), no unused import, local, prop or function, no missing type import, no `page.locator('body')` and no unscoped `page.getByText(...)` in a spec (use `visibleText(page, …)` or a scoped locator).

One commit on top of your base, in English, that says what comes back and why, ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Keep the machine's default commit identity. `git status --short` must be empty. Push with `git push origin HEAD:refs/heads/t3/1565-back-12`. Open no PR, post nothing on GitHub, start no subagents.

Report, at most 60 lines: the pushed commit and its base; per row K1 to L12, M14 and M15 what came back (file and case title), whole or as an assertion, and the red result of its planted fault and variant, or the kept case that already catches it; the commands you ran with their results; anything you could not run.

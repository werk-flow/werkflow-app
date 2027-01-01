# Extra for batches of `lib/ui`

Read this after BRIEF.md. These are unit tests of the web screens: pure functions, components rendered to text, and scans over the real source.

- Line numbers and code count on `origin/main` at `ff602ea4d0`. Read the tests and the code there.
- A case earns its place when it shows a user-visible rule: what an action sends, what a role sees or may do, a value that must survive a refresh, a failed or late answer, a number, date or time shown to a person.
- Usually not worth a test: CSS classes, exact wording of a harmless label, the order of decoration, a loading screen that renders at all, a state the types already exclude, the same pure function with a fifth similar input.
- A scan over the real tree that enforces a repository rule stays. Its made-up samples: one caught breach and one accepted correct form are usually enough, unless two samples guard different branches of the scanner.
- Money, prices, invoices and payments, recorded time, breaks, corrections, accounts and periods, absences, access, roles, organization boundaries, sign-in, security, privacy, secrets, offline saves and data are protected: such a case is `keep` with `yes` in the third column, unless another named case proves the very same thing.
- Before you call something covered, open the cover at `ff602ea4d0` and check that it runs the same branch: same role, caller, input, order of answers. Likely places: another file in `lib/ui`, the unit test of the function's own module, `tests/ui-contracts`, `tests/acceptance`, `tests/audit/layout` and `tests/audit/wave-*`, the lint rules. Do not rely on `tests/audit/visual/acceptance-sets`: several of those sets are about to go.
- Name the concrete fault you would plant for each `delete`, and check in your head that the cover fails on it. Never name a case you judge `delete` yourself.
- Cases that other deletions already rely on and that stay: everything in `work-detail-actions.test.tsx`, `office-job-loading.test.tsx`, `read-cause`, `window-read-plan`, `save-echoes`, `occurrence-save-echo`, and any case a comment names as the cover of another.
- Say in your final message which whole files could go, and which cases are slow because they wait or loop.

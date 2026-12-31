# Builder of one deletion pull request (werk-flow/werkflow-planning#1565)

The cases are judged; do not judge them again. The branch you check out already holds the mechanical deletion: every whole `delete` case in the folder is gone, apart from those marked `delete` in your work list.

`test-cleanup/work-<area>.tsv` is your work list: id (`file#n`, n is the case's number in the file before any deletion, at commit 719688632b), test title, verdict, protected, reason, exact instruction or cover.

A case whose protected column is `yes` stays exactly as it stands on `origin/main`: no deletion, no dropped row, no shorter version. When a line of your list says otherwise, skip it; when the script cut such a case, bring it back.

1. Carry out every line exactly: `rows` and `move` by their instruction; `delete` lines stand inside a condition or loop the script could not cut, so remove them by hand. When an instruction does not fit the code, keep the case as it is and say so.
2. Remove what nothing uses any more: imports, helpers, constants, fixtures and mocks in the test files, and helper or fixture files only deleted tests used. An empty `describe` goes. Never change a product, script or tool file, except to delete an export that now has no user at all or to drop its `export`; name each one in your final message.
3. Search the repository, docs and configuration included, for the names of deleted test files and deleted test titles, and repair each reference. A document that points to a deleted proof points to the proof that stays, or loses the sentence.
4. Do not weaken, rewrite or "improve" any case that stays. Do not touch a comment that is still true.
5. Checks, all must pass: every test file you or the script changed (`bun test --timeout 60000 <files>`), `lib/conventions` and `lib/docs` the same way, `bun run lint <changed files>`, `bunx prettier --check <changed files>`, `bun run docs:check`. If a check compares counts or lists of tests, update it as its own message says and name it. No build, no full type check, no `verify`, no Boat, no captures. Look for unused variables yourself; the type check runs later elsewhere.
6. Read the whole diff once against `origin/main`: each removed line belongs to a listed case or to something only such cases used.
7. Commit (plain English subject, trailer `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`) and push to the same branch. No pull request, no subagents.

Final message, short: the commit, what you could not carry out, exports and files you removed beyond the list, references you repaired, and each check with its result.

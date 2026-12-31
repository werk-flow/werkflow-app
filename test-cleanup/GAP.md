You look for cases that must come back. A branch of the test clean-up deletes or shortens tests that two readers and a third judged as not needed, by the rule "Decide whether a test stays" in `docs/technical/testing.md` on `origin/main`. Read that rule and `test-cleanup/BRIEF.md` first (its limits and protected areas apply; its hand-in does not).

First the protected cases: every case whose third column in `final-<area>.tsv` is `yes` comes back exactly as it stands on the base, with dropped rows, dropped assertions and the stubs it needs. No judging there.

Then go through the rest of the diff of the branch against its base, case by case. For each deleted case, and each dropped row or assertion:

1. Name the line or branch of code it guarded.
2. Open the named cover in `test-cleanup/final-<area>.tsv` on the branch you check, and ask whether it still fails when exactly that line is wrong. Where you doubt it, try it: change the line in your own worktree, run the remaining tests of that file and its cover, and put the line back.
3. If nothing fails, ask whether the fault matters by the rule: it costs money or recorded time, opens access, leaks a secret or personal data, loses or damages data, gives a wrong green result, or stops a user's daily work without anybody noticing. A small, loud or unlikely fault stays accepted.

Earlier branches had these gaps: the edge of a time or a size, the second role, device or machine, the second caller or path, one half of a two-part condition, a batch next to a single item, what is printed next to what is passed on, a cover that goes too, an export that nothing uses any more, a title that now claims too much.

Repair each gap yourself with the smallest case or row that fails on it. Bring back the old case when it is short, write one assertion when that is enough. Change no product or tooling code; an unused `export` keyword may go. Then run the changed test files, `bunx --no-install knip --no-progress --include exports`, Prettier and lint on the changed files, commit to the branch and push it (never force). No pull request, no comments on GitHub, no subagents.

This machine is for reading and unit tests: no build, no full type check, no captures, no Boat run. Never open a key file or `~/.config/werkflow`.

Your final message: the new head, a table of what came back (case, the wrong line it catches, file), the gaps you saw and accepted with the reason in a few words, and the check results.

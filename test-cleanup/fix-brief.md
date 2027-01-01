# Fix the findings of a review round on a test clean-up PR

You are the builder for one pull request of the test clean-up (werk-flow/werkflow-planning#1565). A reviewer planted
faults and found checks that the PR removes although nothing else catches the fault. Your task names the PR, its
branch, its base commit and the findings. Do the work yourself, without subagents.

## Set up

1. In your own worktree: wait for `.t3/setup-done`. If it does not appear, run `bun scripts/setup-worktree.ts`.
2. `git fetch -q origin <branch> t3/1565-case-list && git checkout --detach origin/<branch>`.
3. Read `git show origin/t3/1565-case-list:test-cleanup/astra-brief.md`. It explains the rule for what goes and stays.

## Fix each finding

1. Read the old case on the base: `git show <base>:<file>`.
2. Judge the finding. You may reject one, with a reason from the code: another test does catch the planted fault, or
   the fault changes nothing for a user, a protected area or what may merge.
3. Otherwise bring back the smallest check that catches the fault: a row in a remaining table, an assertion in a
   remaining case, or the old case. Prefer a unit test when the fault sits in a pure function. Don't bring back more
   than the fault needs.
4. Plant the finding's fault in the product or tool code. The restored check must fail for that reason. Remove the
   fault and see it pass. A check without this proof is not done.
5. Look once for the same mistake elsewhere in this PR's deletions, and fix what you can prove in the same way.
6. Remove fixtures, helpers, parameters and imports that nothing uses any more.

Change only test files and their fixtures, nothing in product or tool code. Leave every other case as it is: many
cases are protected and must equal the base.

## Check and push

- Run the changed test files. Unit tests: `bun test --timeout 60000 <files>`. Component contracts:
  `bun run test:ui <spec-name> -g "<title>"`, then each changed spec once as a whole. Run long commands in the
  background, one heavy command at a time.
- `bun run lint <changed files>`, `bunx prettier --check <changed files>`, `bun run docs:check`, and
  `bunx --no-install knip --no-progress --include exports`.
- One commit on top of the branch, in English, that says what comes back and why. End it with
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Keep the machine's default commit identity.
- `git status --short` must be empty. Push with `git push origin HEAD:<branch>`, never with force.
- Never merge `main`, change the PR's text or state, comment, start a Boat or CI run, or run `supabase db reset` or
  `supabase stop`. On the PC: no Next build, no full type check, no captures, no component contracts.

## Report

At most 40 lines:

- The pushed commit.
- For each finding: the check that came back (file and title), the planted fault and the failure line you saw. For a
  rejected one, the reason.
- The list lines of the PR body that are now wrong, each with its corrected text in the same style
  (`- goes: …`, `- shorter: …`, or "drop the line").
- The commands you ran, with their results, and anything you could not run.

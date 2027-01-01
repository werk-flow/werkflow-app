---
name: file-pr
description: Use when you file, open or create a pull request.
---

Adapted for WerkFlow from t3dotgg/tstack (MIT, [license](../LICENSE-tstack)).

# File PR

1. Run `gh pr list --head <branch>`. If a PR exists, update it instead.
2. Read the diff against `origin/main`. It solves one problem and matches the goal.
3. Write the PR title in plain English. It becomes the squash commit. Say what changes for the user or developer. Omit type prefixes.
4. Follow `.github/pull_request_template.md` for the body.
   - For each planning issue this PR finishes, write `Closes werk-flow/werkflow-planning#<n>` on its own line. GitHub closes it at merge. For an epic or unfinished work, use `Part of werk-flow/werkflow-planning#<n>`. Check the rest of the body and commit messages for accidental closing keywords. Even `closes #<n>` in a sentence targets an issue in the app repository.
   - **Problem:** what was wrong or missing, and for whom, in the owner's terms. Then how the change solves it. Never open with a file inventory.
   - **Verification:** one line on how you proved it, then what you ran and saw. A PR that fixes a defect pastes the output of `bun run test:fails-first`: its regression tests must fail on the base's source. If [none stays](../../../docs/technical/testing.md#decide-whether-a-test-stays), paste the output from before you deleted them, or say why the fix has none. Name only the regression tests when other changed tests are guards (`bun run test:fails-first -- <test file>`). For an SQL or browser test, record the command and its failure without the fix.
   - **Review:** the [review level](../../../docs/technical/coderabbit.md#choose-the-review-level) with its reason, and the astra-loop line for level 1 and 2.
   - End with the model and harness that did the work, as the template shows.
5. Check the title, body and attachments for secrets and personal data.
6. Open it as a draft: `gh pr create --draft --base main --title <title> --body-file <file>`. If GraphQL is used up: `gh api repos/<owner>/<repo>/pulls -f title=<title> -f head=<branch> -f base=main -F draft=true -F body=@<file>`. Open it before `astra-loop`'s first round. Mark the PR ready once it is [finished](../../../docs/technical/boat-budget.md) and its selected groups have passed, or Boat's [day is used up](../../../docs/technical/boat-budget.md#when-the-days-time-is-used-up) ([babysit a pull request](../../../docs/technical/coderabbit.md#babysit-a-pull-request)).
7. Call `link_pull_request` with the PR URL.
8. Upload screenshots to `pr-screenshots-<digit>`, where `<digit>` is the last digit of the PR number. Name each image `pr<number>-<what>.png`. Run `gh release upload pr-screenshots-<digit> <file>`, embed `https://github.com/werk-flow/werkflow-app/releases/download/pr-screenshots-<digit>/<name>` in the body, and run `gh pr edit <number> --body-file <file>`. After replacing a picture, delete your PR's assets that its body no longer shows. Use only synthetic data in this public repository. Never commit a PR-only image or push a branch for one. `.github/workflows/pr-screenshots.yml` deletes a PR's assets when it closes.

Example problem and change

> The new-job test sometimes typed its job number while the form still loaded the suggested one, so it failed at random. The test now waits for the suggestion.

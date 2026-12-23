---
name: file-pr
description: Use when you file, open or create a pull request.
---

Adapted for WerkFlow from t3dotgg/tstack (MIT, [license](../LICENSE-tstack)).

# File PR

1. Run `gh pr list --head <branch>`. If a PR exists, update it instead.
2. Read the diff against `origin/main`. It solves one problem and matches the goal.
3. Write the title. It becomes the squash commit: plain English, what changes for the user or developer, no type prefix. Copy the style of `git log --oneline origin/main`.
4. Write the body in the sections of `.github/pull_request_template.md`:
   - **Problem:** what was wrong or missing, and for whom, in the owner's terms. Then how the change solves it. Never open with a file inventory.
   - **Verification:** one line on how you proved it, then what you ran and saw. A PR that fixes a defect pastes the output of `bun run test:fails-first`: its regression tests must fail on the base's source. Name only the regression tests when other changed tests are guards (`bun run test:fails-first -- <test file>`). For an SQL or browser test, record the command and its failure without the fix.
   - **Review:** the [review level](../../../docs/technical/coderabbit.md#choose-the-review-level) with its reason, and the astra-loop line for level 1 and 2.
   - End with the model and harness that did the work, as the template shows.
5. Check the title, body and attachments for secrets and personal data.
6. Open it as a draft: `gh pr create --draft --base main --title <title> --body-file <file>`. If GraphQL is used up: `gh api repos/<owner>/<repo>/pulls -f title=<title> -f head=<branch> -f base=main -F draft=true -F body=@<file>`. Open it before `astra-loop`'s first round. No PR run runs a browser shard; they run once in the queue. Mark the PR ready once it is [finished](../../../docs/technical/boat-budget.md) and its selected groups have passed, or Boat's [day is used up](../../../docs/technical/boat-budget.md#when-the-days-time-is-used-up) ([babysit a pull request](../../../docs/technical/coderabbit.md#babysit-a-pull-request)).
7. Call `link_pull_request` with the PR URL.
8. Screenshots: `gh` cannot attach an image to a PR, so each image is an asset of the `pr-screenshots` prerelease. Name it `pr<number>-<what>.png`, upload it with `gh release upload pr-screenshots <file>`, embed `https://github.com/werk-flow/werkflow-app/releases/download/pr-screenshots/<name>` in the body, and update the PR with `gh pr edit <number> --body-file <file>`. The repository is public: synthetic data only. Never commit a PR-only image or push a branch for one. `.github/workflows/pr-screenshots.yml` deletes a PR's assets when it closes.

Bad problem line:

> Added a poll on the job-number field in the job spec helper and removed the retry wrapper.

Good:

> The new-job test sometimes typed its job number while the form still loaded the suggested one, so it failed at random. The test now waits for the suggestion.

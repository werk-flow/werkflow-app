<!--
One problem per PR. Title: what changes for the user or the developer, in plain English.
The PR's own thread merges at the merge gate (docs/technical/coderabbit.md, "The merge gate").
Full stop or AGENTS.md changes wait for the owner.
-->

<!-- For each planning issue, copy one line outside this comment and replace <n>.
If the PR finishes the issue, use
Closes werk-flow/werkflow-planning#<n>
For an epic or unfinished work, use
Part of werk-flow/werkflow-planning#<n>
Check for stray closing keywords. A bare #<n> targets this repository. -->

## Problem

<!-- The problem in a sentence or two: expected behavior, observed behavior, who is affected. -->

## Change

<!-- How this change solves it. Name a migration (at most one per PR, with its regenerated types)
and how it stays expand-only (docs/technical/environments.md, "The migration rule"). -->

## Verification

<!-- What you ran and what you observed: the focused tests or groups, the draft's `Check`,
a manual check. State what you could not check. "Tests pass" alone is not enough. -->

## Screenshots

<!-- UI changes only: before and after, both themes, 375 px and desktop, synthetic data only.
Upload pr<number>-<what>.png to pr-screenshots-<digit> using the PR number's last digit.
Embed the images here (file-pr skill). Never commit them or push a branch for them. Delete this section otherwise. -->

## Review

<!-- "Review level: <0|1|2>, because <reason>" (docs/technical/coderabbit.md, "Choose the review level").
Level 1 and 2 add the astra-loop line: "Reviewed with astra-loop: <N> rounds with <model>. Astra verdict:
<approved|not approved>." -->

## Deletion pass

<!-- What the deletion pass removed, or "nothing to remove" with the reason
(docs/technical/code-quality.md, "Deletion pass and review"). -->

<!-- End with the model and harness that did the work, e.g. "Claude Opus 5.5 in Claude Code (T3 Code)". -->

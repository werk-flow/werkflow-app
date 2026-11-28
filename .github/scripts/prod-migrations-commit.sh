#!/usr/bin/env bash
# The newest commit whose migrations reached PROD, for the rollback's schema guard (rollback-target.sh).
# Usage: prod-migrations-commit.sh    Writes applied=<commit> to $GITHUB_OUTPUT (stdout outside Actions).
#
# release.yml applies a commit's migrations before it advances `production`, and `db push` applies them
# one file at a time, so a release that failed, even in that step, may have applied migrations
# `production` lacks. The answer is the newest of the head of `production` and the commit of the newest
# release run in which any attempt reached "Apply pending migrations to PROD", read newest first through the whole history.
# The tag prod-migrations-attempt, which release.yml moves before PROD's first migration, answers it;
# until a release has set it, the release runs do. A failed read, or a commit Git cannot place, fails
# the step: no target is safe without it.
# Needs GH_TOKEN, GH_REPO and the history of origin/production.
set -euo pipefail

applied="$(git rev-parse origin/production)"
# release.yml moves this tag to its commit before PROD's first migration, so it covers every attempt.
attempt="$(git ls-remote --tags origin refs/tags/prod-migrations-attempt | cut -f 1)" \
  || { echo "::error::GitHub did not answer for the tag prod-migrations-attempt."; exit 1; }
if test -n "$attempt"; then
  git cat-file -e "${attempt}^{commit}" 2> /dev/null \
    || { echo "::error::prod-migrations-attempt names ${attempt}, which this checkout lacks."; exit 1; }
  if git merge-base --is-ancestor "$applied" "$attempt"; then applied="$attempt"; fi
  echo "The newest commit whose migrations reached PROD: ${applied}."
  echo "applied=${applied}" >> "${GITHUB_OUTPUT:-/dev/stdout}"
  exit 0
fi
# Until the first release records the tag, the release runs stand in: every page, newest first, so no
# attempt falls outside a window. A failed page fails the step.
runs="$(gh api --paginate "repos/${GH_REPO}/actions/workflows/release.yml/runs?per_page=100" --jq '.workflow_runs[] | "\(.id) \(.head_sha)"')" \
  || { echo "::error::GitHub did not list the release runs."; exit 1; }
while read -r run sha; do
  test -n "$run" || continue
  steps="$(gh api "repos/${GH_REPO}/actions/runs/${run}/jobs?filter=all&per_page=100" \
    --jq '[.jobs[].steps[]? | select(.name == "Apply pending migrations to PROD" and .status != "queued" and .conclusion != "skipped")] | length')" \
    || { echo "::error::GitHub did not list the jobs of release run ${run}."; exit 1; }
  if test "$steps" -gt 0; then
    # The newest such run; it counts when it is ahead of production, and Git must place it.
    git cat-file -e "${sha}^{commit}" 2> /dev/null \
      || { echo "::error::Release run ${run} reached the migrations at ${sha}, which this checkout lacks."; exit 1; }
    if git merge-base --is-ancestor "$applied" "$sha"; then applied="$sha"; fi
    break
  fi
done <<< "$runs"
echo "The newest commit whose migrations reached PROD: ${applied}."
echo "applied=${applied}" >> "${GITHUB_OUTPUT:-/dev/stdout}"

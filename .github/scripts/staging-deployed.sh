#!/usr/bin/env bash
# Prints the commit that staging's app serves: the one of the newest staging dispatch whose job
# "Deploy staging" succeeded, or "none". A dispatch also ends green when the build budget paused it
# (staging-budget.sh), so a run's own conclusion proves no deploy. Names each newer dispatch
# without a finished deploy on stderr. Needs gh.
set -euo pipefail

repo="${GH_REPO:-werk-flow/werkflow-app}"
runs="$(gh api "repos/$repo/actions/workflows/staging.yml/runs?branch=main&event=workflow_dispatch&per_page=100" | jq -r '
  .workflow_runs | if type == "array" then .[] else error("no list of runs") end
  | [.id, (.head_sha | if test("^[0-9a-f]{40}$") then . else error("no commit") end)] | @tsv')"

while read -r id sha; do
  test -n "$id" || continue
  deploy="$(gh api "repos/$repo/actions/runs/$id/jobs?per_page=100" | jq -er '
    .jobs | if type == "array" then . else error("no list of jobs") end
    | map(select(.name == "Deploy staging")) | .[0] | .conclusion // .status // "missing"')"
  if test "$deploy" = success; then
    echo "$sha"
    exit 0
  fi
  echo "No deploy by the newer run https://github.com/$repo/actions/runs/$id: Deploy staging is $deploy." >&2
done <<< "$runs"
echo none

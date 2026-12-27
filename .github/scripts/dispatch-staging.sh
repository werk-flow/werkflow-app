#!/usr/bin/env bash
# The scheduled nightly compares main with the newest successful staging dispatch.
# Pushes update only the staging backend. A failed read must reach the nightly alert.
set -euo pipefail

head="$(gh api "repos/$GH_REPO/commits/main" | jq -er '.sha | select(test("^[0-9a-f]{40}$"))')"
runs="repos/$GH_REPO/actions/workflows/staging.yml/runs?branch=main&event=workflow_dispatch&status=success&per_page=1"
deployed="$(gh api "$runs" | jq -er '
  .workflow_runs | arrays |
  if length == 0 then "none" else .[0].head_sha | select(test("^[0-9a-f]{40}$")) end')"

if test "$head" = "$deployed"; then
  echo "Staging already built $head."
else
  gh workflow run staging.yml --ref main
fi

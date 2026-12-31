#!/usr/bin/env bash
# The scheduled nightly compares main with the commit that staging's app serves.
# Pushes update only the staging backend. A failed read must reach the nightly alert.
set -euo pipefail

head="$(gh api "repos/$GH_REPO/commits/main" | jq -er '.sha | select(test("^[0-9a-f]{40}$"))')"
deployed="$(bash "$(dirname "$0")/staging-deployed.sh")"

if test "$head" = "$deployed"; then
  echo "Staging already built $head."
else
  gh workflow run staging.yml --ref main
fi

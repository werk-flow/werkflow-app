#!/usr/bin/env bash
# A release moves the tag before its first migration, even if it never advances
# production. The workflow run's head can be newer than the commit it selected.
# Without the tag, rollback cannot infer which destructive markers apply.
set -euo pipefail

attempt="$(git ls-remote --exit-code --tags origin refs/tags/prod-migrations-attempt | cut -f 1)" \
  || { echo "::error::Cannot read prod-migrations-attempt. No rollback target is safe without it."; exit 1; }
git merge-base --is-ancestor origin/production "$attempt" \
  || { echo "::error::prod-migrations-attempt is missing from this checkout or does not contain production."; exit 1; }
echo "applied=${attempt}" >> "${GITHUB_OUTPUT:-/dev/stdout}"

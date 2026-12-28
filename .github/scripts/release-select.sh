#!/usr/bin/env bash
# The only SHA the staging, audit and shipping jobs consume. HEAD is the dispatch commit.
set -euo pipefail
source "$(dirname "$0")/full-run-verdict.sh"

head="$(git rev-parse HEAD)"
case "$FULL_RESULT" in
  success) echo "sha=$head" >> "$GITHUB_OUTPUT"; exit 0 ;;
  skipped)
    if test "$VERIFIED" = true || { test "$MODE" = dry-run && test -z "$RED_RUN"; }; then
      echo "sha=$head" >> "$GITHUB_OUTPUT"
      exit 0
    fi
    test -n "$RED_RUN" || { echo "::error::Missing full run."; exit 1; }
    ;;
  failure | cancelled) RED_RUN="$GITHUB_RUN_ID" ;;
  *) echo "::error::Unexpected full run result: $FULL_RESULT"; exit 1 ;;
esac
if test "$MODE" != scheduled && test "$MODE" != dry-run; then
  echo "::error::The full run failed. A manual release cannot fall back."
  exit 1
fi

# Only commits on the first-parent path can ship. A merge's other parent can have
# a later timestamp. Order by Git history, never by timestamps or workflow ids.
history="$(git rev-list --first-parent origin/production.."$head" | sed '1d')"
attempt="$(git rev-parse --verify refs/tags/prod-migrations-attempt)"
if test -n "$history"; then
  # Read three lists even after hundreds of merges. The oldest commit bounds the
  # query, including reruns of workflows created before the last release.
  since="$(git log --first-parent --format=%ct origin/production.."$head" | sort -n | sed -n 1p)"
  since="$(jq -nr --argjson since "$since" '$since | strftime("%Y-%m-%d")')"
  index=""
  for workflow in nightly main-full-run release; do
    runs="$(full_runs "actions/workflows/${workflow}.yml/runs?branch=main&created=%3E%3D${since}")"
    index+="$runs"$'\n'
  done
  for sha in $history; do
    [[ "$index" = *"$sha "* ]] || continue
    git merge-base --is-ancestor origin/production "$sha" || continue
    git merge-base --is-ancestor "$attempt" "$sha" || continue
    latest="$(newest_full_run "$sha" "$index")"
    echo "Newest full run on ${sha}: ${latest:-none}"
    if test "$(cut -d ' ' -f 2 <<< "$latest")" = success; then
      echo "sha=$sha" >> "$GITHUB_OUTPUT"
      echo "::notice::Selected $sha after $head failed run $RED_RUN."
      exit 0
    fi
  done
fi
reason="Nothing green was newer than production and at or beyond the migration attempt. Left out $head after https://github.com/werk-flow/werkflow-app/actions/runs/$RED_RUN."
echo "reason=$reason" >> "$GITHUB_OUTPUT"
echo "::notice::$reason"

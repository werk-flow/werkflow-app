#!/usr/bin/env bash
# The release decision for .github/workflows/release.yml, on the checked-out main commit.
# Usage: release-candidate.sh <manual|scheduled|dry-run>
#
# Check the starting commit before spending a full run. release-select.sh makes the
# final decision after that run, or uses red_run to look for an older green commit.
# Needs GITHUB_REF and origin/production fetched. GH_TOKEN is optional.
set -euo pipefail

mode="$1"
case "$mode" in manual | scheduled | dry-run) ;; *) echo "::error::Unknown mode ${mode}."; exit 1 ;; esac
source "$(dirname "${BASH_SOURCE[0]}")/full-run-verdict.sh"

test "$GITHUB_REF" = refs/heads/main \
  || { echo "::error::A release starts on main, not ${GITHUB_REF}."; exit 1; }
sha="$(git rev-parse HEAD)"
echo "sha=$sha" >> "$GITHUB_OUTPUT"

# Stop testing this commit. Only a red_run permits a scheduled fallback.
skip() {
  {
    echo "release=false"
    echo "skip=$1"
    echo "skip_reason=$2"
  } >> "$GITHUB_OUTPUT"
  echo "::notice title=Candidate held::$2"
  exit 0
}

# A later release may already have shipped this commit or a descendant.
if test "$mode" != manual && git merge-base --is-ancestor "$sha" origin/production; then
  if test "$sha" = "$(git rev-parse origin/production)"; then
    skip no-change "main (${sha}) equals production; nothing to release."
  fi
  skip no-change "production already contains ${sha}; a later release shipped it."
fi
git merge-base --is-ancestor origin/production "$sha" \
  || { echo "::error::production is not an ancestor of main; it only ever moves forward."; exit 1; }

# A rollback (rollback.yml) opens the issue "Rollback in place" before it switches the domain, and main
# still holds the code it rolled back. A scheduled run holds until a release by hand, which closes the
# issue, ships a main that holds the fix. ROLLBACK_ISSUE is that issue's number, empty when none is open.
if test "$mode" != manual && test -n "${ROLLBACK_ISSUE:-}"; then
  skip red-run "A rollback is in place (#${ROLLBACK_ISSUE}). Release by hand (gh workflow run release) once main holds the fix."
fi

# The newest full run on the commit decides (full-run-verdict.sh); a failed read or a malformed row
# stops the gate.
latest="$(newest_full_run "$sha")" || exit 1
echo "Newest full run on ${sha}: ${latest:-none}"
conclusion="$(echo "$latest" | cut -d ' ' -f 2)"

if test "$conclusion" = success; then
  verified=true
  plan="reuses its green full run"
elif [[ "$mode" != manual && -n "$conclusion" && "$conclusion" != unfinished && "$conclusion" != incomplete ]]; then
  # A scheduled release never reruns a red full run until it passes; main is repaired through a PR.
  echo "red_run=$(cut -d ' ' -f 4 <<< "$latest")" >> "$GITHUB_OUTPUT"
  skip red-run "The newest full run on main (${sha}) ended ${conclusion}: $(echo "$latest" | cut -d ' ' -f 3)"
else
  verified=false
  plan="runs the full suite first and ships only on green"
fi
echo "verified=$verified" >> "$GITHUB_OUTPUT"
echo "release=true" >> "$GITHUB_OUTPUT"

if test "$mode" = dry-run; then
  echo "::notice title=Dry run::A scheduled release would ship ${sha}; it ${plan}."
else
  echo "The release of ${sha} ${plan}."
fi
echo "Commits since production:"
git log --oneline origin/production.."$sha"

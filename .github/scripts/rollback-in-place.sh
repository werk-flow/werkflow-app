#!/usr/bin/env bash
# Whether a rollback is in place: the open issue "Rollback in place" that rollback.yml opens before it
# switches the domain, and that a release closes. Writes issue=<number> (empty when none is open) and
# switched=<deployment> (the build a finished Instant Rollback reached, from the issue's "Switched to"
# line; empty before one finished) to $GITHUB_OUTPUT (stdout outside Actions). A failed read fails
# the step, so nothing ships or resumes on a guess. Needs GH_TOKEN and GH_REPO.
set -euo pipefail
found="$(gh issue list --state open --label ci-alert --limit 100 --json number,title,body \
  --jq '[.[] | select(.title == "Rollback in place")][0] // empty')" \
  || { echo "::error::GitHub did not list the open ci-alert issues."; exit 1; }
issue="$(jq -r '.number // empty' <<< "${found:-null}")"
body="$(jq -r '.body // ""' <<< "${found:-null}")"
switched="$(sed -n 's/^Switched to \(dpl_[A-Za-z0-9]*\)\.$/\1/p' <<< "$body" | tail -n 1)"
attempt="$(sed -n 's/^Attempt: \([0-9][0-9-]*\)\.$/\1/p' <<< "$body" | tail -n 1)"
test -z "$issue" || echo "A rollback is in place: #${issue}${switched:+, switched to ${switched}}."
{
  echo "issue=${issue}"
  echo "attempt=${attempt}"
  echo "switched=${switched}"
} >> "${GITHUB_OUTPUT:-/dev/stdout}"

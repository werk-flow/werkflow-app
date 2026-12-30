#!/usr/bin/env bash
# Decides for .github/workflows/staging.yml whether Vercel's monthly credit still pays for a staging
# build (docs/technical/environments.md#vercel). lib/testing/ci/vercel-budget.ts owns the arithmetic.
#
# Outputs build=true or false, and charges=read, unreadable or unchecked. When the charges cannot be
# read, the nightly builds and a dispatch by hand does not. The repository is public, so the log
# holds the verdict only, never an amount, a count or a part of Vercel's answer.
# Needs VERCEL_TOKEN, and NIGHTLY and PRODUCTION_BROKEN as true or false.
set -euo pipefail
source "$(dirname "$0")/vercel-api.sh"

decide() {
  printf 'build=%s\ncharges=%s\n' "$1" "$2" >> "$GITHUB_OUTPUT"
  exit 0
}

if test "$PRODUCTION_BROKEN" = true; then
  echo "Production is broken: this build skips the budget check."
  decide true unchecked
fi

now="$(date +%s)"
# 5 January 2027, 08:00 UTC. The period before it has no credit left, and its nightly must go on.
if test "$now" -lt 1799136000; then
  echo "The budget check has not started yet."
  decide true unchecked
fi

team=teamId=team_B8v4QHjpjZWyFXo6wkhiXkgN
app=projectId=prj_h5ZIXgvJqyy4A7Qqy8Z0j9Ovo86R
day=86400
iso() { jq -rn --argjson time "$1" '$time | todate'; }
# Nine days of builds hold the averages' seven charge days. 32 days of charges hold any whole period.
builds="https://api.vercel.com/v6/deployments?$team&$app&state=READY,ERROR&limit=100&since=$(((now - 9 * day) * 1000))"
charges="https://api.vercel.com/v1/billing/charges?$team&from=$(iso $((now - 32 * day)))&to=$(iso $((now + day)))"
# Vercel answers 503 while its billing data is unavailable, which counts as unreadable. Its words stay
# out of the log.
read_vercel() {
  VERCEL_API_RETRY_SECONDS=120 vercel_api --compressed --max-time 120 "$1" 2> /dev/null
}

verdict="$({ read_vercel "$builds" | jq -c . 2> /dev/null && read_vercel "$charges"; } \
  | bun --no-install scripts/ci/vercel-budget.ts "$now" 2> /dev/null)" || verdict=unreadable

case "$verdict" in
  within)
    echo "Within budget."
    decide true read ;;
  over)
    echo "::notice title=Staging is paused::Over budget. The staging app keeps its last build while its database moves on."
    decide false read ;;
esac
if test "$NIGHTLY" = true; then
  echo "::warning title=Staging build budget::Vercel's charges could not be read. The nightly builds anyway."
  decide true unreadable
fi
echo "::warning title=Staging build budget::Vercel's charges could not be read, so a dispatch by hand does not build."
decide false unreadable

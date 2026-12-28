#!/usr/bin/env bash
# Before release, check every candidate migration against staging, including those applied
# out of order (docs/technical/environments.md, "The migration rule"). The Management API
# token needs database_read on staging alone. Never print the response body in public logs.
set -euo pipefail
# The token stays a shell variable but leaves the environment before any child starts, so curl
# gets it only from its config.
export -n SUPABASE_DEV_READ_TOKEN
source "$(dirname "$0")/curl-headers.sh"

fail() {
  echo "::error title=Staging migrations::$1"
  exit 1
}

unread() {
  fail "The staging migration ledger could not be read (HTTP $1): $2 The release applies nothing to PROD."
}

# The workflow runs in its own checkout. Only the workspace root holds the selected migrations.
committed="$(ls "${GITHUB_WORKSPACE:-.}/supabase/migrations" | sed -nE 's/^([0-9]{14})_.+\.sql$/\1/p' | sort -u)"
test -n "$committed" || fail "supabase/migrations holds no migration."
body="$(mktemp)"
trap 'rm -f "$body"' EXIT
sent=0
# --disable first: no .curlrc adds an option. curl's own error text goes nowhere; its exit code is enough.
status="$(curl --disable --silent --max-time 60 --output "$body" --write-out '%{http_code}' -X POST \
  --config <(curl_headers <<< "Authorization: Bearer ${SUPABASE_DEV_READ_TOKEN}") -H 'Content-Type: application/json' \
  --data '{"query":"select version from supabase_migrations.schema_migrations order by version"}' \
  "https://api.supabase.com/v1/projects/${STAGING_PROJECT_REF}/database/query/read-only" 2> /dev/null)" || sent=$?
test "$sent" = 0 || unread "${status:-000}" "Supabase's answer did not arrive (curl exit ${sent}). Rerun the release once the Supabase API answers."
case "$status" in
  2??) ;;
  401) unread "$status" "Supabase rejected SUPABASE_DEV_READ_TOKEN as expired, revoked or malformed. Replace the repository secret SUPABASE_DEV_READ_TOKEN." ;;
  403) unread "$status" "SUPABASE_DEV_READ_TOKEN may not run read-only queries on staging. It needs the permission database_read on project ${STAGING_PROJECT_REF}. Fix the token behind the repository secret SUPABASE_DEV_READ_TOKEN." ;;
  404) unread "$status" "Supabase found no project ${STAGING_PROJECT_REF} or no read-only query endpoint for SUPABASE_DEV_READ_TOKEN." ;;
  429) unread "$status" "Supabase rate-limited the token. Rerun the release in a few minutes." ;;
  5??) unread "$status" "Supabase failed to run the query. Retry once. Then check access to supabase_migrations for supabase_read_only_user on staging." ;;
  *) unread "$status" "Supabase gave an answer the release does not expect." ;;
esac
# Slurp to reject a second document. Count ASCII digits because jq's `$` matches before a newline.
ledger="$(jq -ers 'if length == 1 and (.[0] | type == "array" and length > 0 and all(.[]; .version | type == "string" and length == 14 and (explode | all(. >= 48 and . <= 57)))) then .[0][].version else error end' "$body" 2> /dev/null | sort -u)" \
  || unread "$status" "Supabase's answer holds no list of migration versions."
missing="$(comm -23 <(echo "$committed") <(echo "$ledger"))"
if test -n "$missing"; then
  fail "Missing from staging ($(wc -l <<< "$missing" | tr -d ' ')): $(paste -sd ' ' - <<< "$missing"). Wait for the staging run or fix it before releasing to production."
fi
echo "Staging has all $(wc -l <<< "$committed" | tr -d ' ') migrations of this commit."

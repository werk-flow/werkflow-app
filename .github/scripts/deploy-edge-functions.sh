#!/usr/bin/env bash
# staging.yml deploys staging functions. release.yml and rollback.yml deploy production functions.
# Usage: deploy-edge-functions.sh <project ref> [--present-only] | --check-fallback
#
# The functions are named: each checks its own caller (the mail functions a secret key, health
# its token), so none needs a JWT. A new function deploys only once it is named here, and
# lib/security/edge-functions.test.ts fails until it is. --use-api bundles on Supabase's side, so
# the runner pulls no Docker image and meets no registry rate limit.
#
# It deploys the source in ./supabase/functions. A rollback or release fallback may predate a
# named function. --present-only leaves that function untouched. All other deploys require it.
# The CLI waits out a 429 on a function's upload itself, but gives up on the first dropped
# connection or 5xx, which would fail staging, a release or a rollback. Deploying the same source
# again is safe, so an output with such a failure gets three more attempts, 100 seconds of waiting
# in all. Any other failure, such as a refusal, ends the step at once.
# Needs SUPABASE_ACCESS_TOKEN and the Supabase CLI.
set -euo pipefail

ref="$1"
mode="${2:-}"
names=(send-invite-email send-email-change-current-otp health)

# A fallback may lack a newly added function, but every function it needs must
# still be named here. Catch a removal or rename before recording any migration.
if test "$ref" = --check-fallback; then
  found=false
  for path in supabase/functions/*; do
    test -d "$path" || continue
    name="${path##*/}"
    [[ "$name" = _* ]] && continue
    for allowed in "${names[@]}"; do
      if test "$name" = "$allowed"; then found=true; continue 2; fi
    done
    echo "::error::The release no longer deploys $name, which the fallback needs."
    exit 1
  done
  "$found" || { echo "::error::No edge function to deploy."; exit 1; }
  exit 0
fi

deploy=()
for name in "${names[@]}"; do
  if test -d "supabase/functions/${name}"; then
    deploy+=("$name")
  elif test "$mode" = --present-only; then
    echo "::warning::supabase/functions/${name} is not in this source; ${name} keeps its deployed version."
  else
    echo "::error::supabase/functions/${name} is missing."
    exit 1
  fi
done
test "${#deploy[@]}" -gt 0 || { echo "::error::No edge function to deploy."; exit 1; }

log="$(mktemp)"
trap 'rm -f "$log"' EXIT
for pause in 10 30 60 none; do
  if supabase functions deploy "${deploy[@]}" --project-ref "$ref" --use-api --no-verify-jwt 2>&1 | tee "$log"; then
    exit 0
  fi
  test "$pause" != none || break
  grep -Eq 'failed to [a-z ]+: TransportError|unexpected [a-z ]+ status 5[0-9]{2}:' "$log" || break
  echo "::warning::Supabase's API did not take the deploy; trying again in ${pause} seconds."
  sleep "$pause"
done
exit 1

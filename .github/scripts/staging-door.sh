#!/usr/bin/env bash
# The check of the phone app's staging address in .github/workflows/health.yml: Vercel's firewall
# denies the web app there, and only the phone's own routes answer (docs/technical/phone-setup.md).
# The address is out of Vercel Authentication, so the firewall rule alone keeps staging closed.
# Usage: staging-door.sh <address>
#
# Both requests carry no session and no secret. The repository is public, so a failure names a
# status and what to do, never an answer's body.
# BREAK_CHECK=staging-door asks for a path that the rule lets through where the web app's page is
# expected, to prove that an open page fails this step.
set -euo pipefail

check=staging-door
address="$1"
closed=/login
if test "${BREAK_CHECK:-}" = "$check"; then
  echo "::warning title=${check}::Manual proof run: a path that the rule lets through stands in for ${closed}."
  closed=/api/field-sync/v1/me
fi

# DEV data only, so a failure assigns nobody (alert-issue.sh).
echo "environment=dev" >> "${GITHUB_OUTPUT:-/dev/null}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failures=0
fail() {
  echo "::error title=${check}::$1"
  failures=$((failures + 1))
}

# Prints the HTTP status. On a timeout or refused connection curl prints 000 itself and exits non-zero.
get() {
  curl --silent --max-time 30 --dump-header "$work/headers" --output "$work/body" \
    --write-out '%{http_code}' "${address}$1" || true
}

# The app answers 403 as well, so only Vercel's own header proves that the firewall refused.
status="$(get "$closed")"
if test "$status" = 000; then
  fail "The address did not answer, so whether staging is closed is unknown."
elif ! grep -qi '^x-vercel-mitigated: deny' "$work/headers"; then
  fail "The firewall did not deny a page of the web app (HTTP ${status}). Remove the address's Deployment Protection Exception first, then repair the rule."
fi

status="$(get /api/field-sync/v1/me)"
if test "$status" != 403 || ! jq -e '.code == "forbidden"' "$work/body" > /dev/null 2>&1; then
  fail "The phone's routes did not answer with the app's own refusal (HTTP ${status}), so the staging app cannot reach staging."
fi

test "$failures" = 0 || exit 1
echo "${check}: ok"

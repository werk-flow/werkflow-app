#!/usr/bin/env bash
# One read-only check of one credential for .github/workflows/health.yml.
# Usage: health-check.sh <environment> <check-id> <kind> <secret variable> [argument]
#
# <environment> is prod for a credential production depends on, else dev. The step's
# `environment` output carries it, so the report assigns the owner only when a prod
# check failed (alert-issue.sh); the step itself is the one place that says so.
#
# The repository is public, so nothing here prints a value, a provider
# answer or a URL that carries a credential: a failure names the check and,
# at most, an HTTP status or the names of the endpoint's failed checks.
# When BREAK_CHECK equals <check-id>, the credential is swapped for an invalid
# one of the same kind first, to prove that a broken credential fails this step.
set -euo pipefail
source "$(dirname "$0")/curl-headers.sh"

environment="$1"
check="$2"
kind="$3"
variable="$4"
argument="${5:-}"
value="${!variable:-}"

fail() {
  echo "::error title=${check}::$1"
  exit 1
}

case "$environment" in
  dev | prod) echo "environment=${environment}" >> "${GITHUB_OUTPUT:-/dev/null}" ;;
  *) fail "Unknown environment ${environment}: dev or prod." ;;
esac

test -n "$value" || fail "${variable} is not configured."

if test "${BREAK_CHECK:-}" = "$check"; then
  echo "::warning title=${check}::Manual proof run: ${variable} is replaced by an invalid value."
  case "$kind" in
    # The same host and user with a wrong password, so authentication is what fails.
    database) value="$(printf '%s' "$value" | sed -E 's#(://[^:/@]+:)[^@]*@#\1invalid@#')" ;;
    # A fresh key that GitHub does not know.
    deploy-key)
      ssh-keygen -q -t ed25519 -N '' -f "$RUNNER_TEMP/invalid-key" > /dev/null
      value="$(cat "$RUNNER_TEMP/invalid-key")" ;;
    *) value="invalid-$(openssl rand -hex 24)" ;;
  esac
fi

# Prints the HTTP status of a request to $argument, a GET unless the arguments add curl options,
# with the header lines on stdin; the body goes to the file in $body. The headers reach curl as a
# config on a file descriptor (curl-headers.sh).
body="$RUNNER_TEMP/${check}.json"
# On a timeout or refused connection curl prints 000 itself and exits non-zero.
get() {
  curl --silent --max-time 30 "$@" --output "$body" --write-out '%{http_code}' \
    --config <(curl_headers) "$argument" || true
}

# Fails when the expiry date the provider reports (YYYY-MM-DD in UTC, or nothing) is not the one
# recorded for the credential, so a rotation that forgot the record shows within a week.
matches_recorded_expiry() {
  local recorded
  recorded="$(awk -F '\t' -v name="$variable" '$1 == name { print $3 }' "$(dirname "$0")/credential-expiry.tsv")"
  test -n "$1" || fail "The provider reported no expiry date for ${variable}; credential-expiry.tsv says ${recorded:-nothing}."
  test "$1" = "$recorded" \
    || fail "${variable} works and expires on $1, but credential-expiry.tsv says ${recorded:-nothing}. Correct the recorded date; no rotation is needed."
}

case "$kind" in
  # A bearer token read: Supabase Management API, Vercel API, GitHub API. GitHub and Vercel also
  # tell a token its own expiry date; Supabase does not.
  bearer)
    headers="$RUNNER_TEMP/${check}.headers"
    status="$(get --dump-header "$headers" <<< "Authorization: Bearer ${value}")"
    test "$status" = 200 || fail "${variable} was refused or unreachable (HTTP ${status})."
    case "$argument" in
      https://api.github.com/*)
        matches_recorded_expiry "$(tr '[:upper:]' '[:lower:]' < "$headers" \
          | sed -nE 's/^github-authentication-token-expiration: ([0-9]{4}-[0-9]{2}-[0-9]{2}) .*/\1/p')" ;;
      https://api.vercel.com/*)
        argument=https://api.vercel.com/v5/user/tokens/current
        status="$(get <<< "Authorization: Bearer ${value}")"
        test "$status" = 200 || fail "${variable} could not read its own expiry date (HTTP ${status})."
        matches_recorded_expiry "$(jq -r '.token.expiresAt // empty | . / 1000 | todate | .[:10]' "$body" 2> /dev/null || true)" ;;
    esac ;;

  # libpq takes the password from PGPASSWORD, so psql's arguments hold the URL without it. The
  # URL carries the password percent-encoded in its user info; PGPASSWORD takes it decoded, and
  # printf -v keeps a decoded trailing newline. Only a postgres URL with one `@` and a query of
  # the options below passes: any other form could carry a credential into the arguments.
  # A Supabase Management API read-only query, `select 1`; its answer stays in $body.
  read-only-query)
    status="$(get -X POST -H 'Content-Type: application/json' --data '{"query":"select 1"}' <<< "Authorization: Bearer ${value}")"
    case "$status" in
      200 | 201) ;;
      *) fail "${variable} could not run select 1 (HTTP ${status})." ;;
    esac ;;

  database)
    case "$value" in *$'\n'*) fail "${variable} holds a line break." ;; esac
    # No wider than push-migrations.py, or only the release would find an address the push refuses.
    grep -qE '^postgres(ql)?://[^:/@]+(:[^@]*)?@[^:/?@,%]+(:[0-9]+)?(/[^?@]*)?(\?[^@]*)?$' <<< "$value" \
      || fail "${variable} is no postgres:// URL with a user name, one @ and one plain host."
    grep -qE '^[^?]*(\?((sslmode|connect_timeout|application_name)=[A-Za-z0-9_.-]*(&|$))*)?$' <<< "$value" \
      || fail "${variable} has a query option other than sslmode, connect_timeout or application_name."
    test -z "$(sed -n 's/^[^?]*?//p' <<< "$value" | tr '&' '\n' | cut -d= -f1 | sort | uniq -d)" \
      || fail "${variable} repeats a query option."
    address="$(sed -E 's#^([^:/]+://[^:/@]+):[^@]*@#\1@#' <<< "$value")"
    password="$(sed -nE 's#^[^:/]+://[^:/@]+:([^@]*)@.*#\1#p' <<< "$value")"
    password="${password//\\/\\\\}"
    printf -v password '%b' "${password//%/\\x}"
    PGPASSWORD="$password" psql "$address" --no-psqlrc --quiet --tuples-only --command 'select 1' > /dev/null 2>&1 \
      || fail "${variable} could not run select 1." ;;

  deploy-key)
    key="$RUNNER_TEMP/deploy-key"
    # The umask creates the key 0600, so no reader sees it before ssh does. A redirection keeps an
    # existing file's mode, so a key file left from an earlier run goes first.
    rm -f "$key"
    (umask 077; printf '%s\n' "$value" > "$key")
    GIT_SSH_COMMAND="ssh -i ${key} -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new" \
      git ls-remote --exit-code "$argument" refs/heads/production > /dev/null 2>&1 \
      || { rm -f "$key"; fail "${variable} could not read the production branch over SSH."; }
    rm -f "$key" ;;

  # An app or Supabase health endpoint: the token header, plus the Vercel
  # automation bypass for a protected deployment.
  endpoint | protected-endpoint)
    if test "$kind" = protected-endpoint; then
      test -n "${VERCEL_AUTOMATION_BYPASS_SECRET:-}" || fail "VERCEL_AUTOMATION_BYPASS_SECRET is not configured."
      status="$(printf '%s\n' "x-health-check-token: ${value}" \
        "x-vercel-protection-bypass: ${VERCEL_AUTOMATION_BYPASS_SECRET}" | get)"
    else
      status="$(get <<< "x-health-check-token: ${value}")"
    fi
    case "$status" in
      200) ;;
      404) fail "The endpoint answered like an unknown route: ${variable} differs between GitHub and the deployment, or the deployment lacks it." ;;
      401 | 403) fail "The deployment refused the request before the app (HTTP ${status}): check VERCEL_AUTOMATION_BYPASS_SECRET." ;;
      503)
        # The body names checks only: {"ok":false,"checks":{"name":"ok"|"failed"}}.
        failed="$(jq -r '[.checks | to_entries[] | select(.value != "ok") | .key] | join(", ")' "$body" 2> /dev/null || true)"
        fail "Failed checks: ${failed:-unreadable report}." ;;
      *) fail "The endpoint answered HTTP ${status}." ;;
    esac ;;

  *) fail "Unknown check kind ${kind}." ;;
esac

echo "${check}: ok"

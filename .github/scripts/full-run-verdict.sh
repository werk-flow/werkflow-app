#!/usr/bin/env bash
# The newest full run on one main commit, as the release gate and the nightly read it.
# Sourced (release-candidate.sh): `newest_full_run <sha>` prints
#   `<completed_at> <conclusion> <url> <run id>` of the newest one, or nothing while it has none, and
#   returns 1 after an ::error:: on stderr when a read fails or a row is malformed.
# Run (nightly.yml): full-run-verdict.sh head writes head_has_full_run=true to $GITHUB_OUTPUT when
#   the newest full run on GITHUB_SHA, a commit of main, is green, and false otherwise. A failed
#   read fails the step, and the nightly then runs.
# GitHub's REST API answers this public repository's runs and jobs without a token. GH_TOKEN,
# where set, goes along as a header: GitHub allows 60 anonymous requests an hour per IP address,
# which other tenants of a shared runner may spend. Every request goes to this repository on
# api.github.com, whatever the environment names, so no variable can send the token or the
# decision elsewhere.
source "$(dirname "${BASH_SOURCE[0]}")/curl-headers.sh"
readonly api=https://api.github.com/repos/werk-flow/werkflow-app

# The token's header line, or nothing without one.
authorization() {
  test -z "${GH_TOKEN:-}" || curl_headers <<< "Authorization: Bearer ${GH_TOKEN}"
}

# Prints each element of the <key> list of a GitHub answer, one JSON object per line, across the
# pages its Link header names. <path> carries a query already. Anything but a whole 200 that is
# one object holding the list fails, prints nothing of that page, and says on stderr whether
# GitHub's rate limit refused it: a missing page could hold the newest, failed run.
github_list() {
  local path="$1" key="$2" page=1 status sent items work
  work="$(mktemp -d)" || return 1
  while :; do
    sent=0
    status="$(curl --silent --show-error --max-time 30 --output "$work/body" --dump-header "$work/headers" \
      --write-out '%{http_code}' --config <(authorization) --header 'Accept: application/vnd.github+json' \
      "${api}/${path}&per_page=100&page=${page}")" || sent=$?
    if test "$sent" != 0 || test "$status" != 200; then
      if test "$status" = 429 || tr -d '\r' < "$work/headers" 2> /dev/null | grep -qix 'x-ratelimit-remaining: *0'; then
        echo "::error::GitHub's rate limit refused the read of ${path} (HTTP ${status}); the gate does not decide without it." >&2
      else
        echo "::error::GitHub did not answer the read of ${path} (HTTP ${status:-000}, curl exit ${sent}); the gate does not decide without it." >&2
      fi
      rm -rf "$work"
      return 1
    fi
    if ! jq -c --slurp --arg key "$key" '
      if length == 1 and (.[0][$key] | type) == "array" then .[0] else error("no list") end
    ' "$work/body" >> "$work/pages" 2> /dev/null; then
      echo "::error::GitHub's answer to ${path} is not one ${key} list; the gate does not decide without it." >&2
      rm -rf "$work"
      return 1
    fi
    if ! tr -d '\r' < "$work/headers" | grep -qi '^link:.*rel="next"'; then
      # Filtered searches can be truncated. Count actual rows, even on short pages.
      if ! items="$(jq -cs --arg key "$key" '
        [.[][$key][]] as $rows
        | if all(.[]; .total_count == ($rows | length))
            and all($rows[]; .id | type == "number" and . > 0 and floor == .)
            and ($rows | unique_by(.id) | length) == ($rows | length)
          then $rows[] else error("incomplete or duplicate rows") end
      ' "$work/pages")"; then
        echo "::error::GitHub returned an incomplete ${key} list for ${path}." >&2
        rm -rf "$work"
        return 1
      fi
      rm -rf "$work"
      test -z "$items" || printf '%s\n' "$items"
      return 0
    fi
    page=$((page + 1))
  done
}

# An unfinished check must hide an earlier pass. Sort it after every real end time.
readonly full_run_row='if .status == "completed" then
    if (.completed_at | type) == "string"
      and (.completed_at | try (fromdateiso8601 | todateiso8601) catch "") == .completed_at
      and (.conclusion | type) == "string" and (.conclusion | test("\\A[a-z_]+\\z"))
      and (.html_url | type) == "string" and (.html_url | test("\\A\\S+\\z"))
    then "\(.completed_at) \(.conclusion) \(.html_url) \($run)" else error("malformed") end
  elif .status == "queued" or .status == "in_progress" or .status == "waiting" or .status == "requested"
    or .status == "pending" then "pending unfinished https://github.com/werk-flow/werkflow-app/actions/runs/\($run) \($run)"
  else error("malformed") end'

# The workflow must come from main itself. Never trust a check name on another ref or workflow.
full_runs() {
  github_list "$1" workflow_runs | jq -rs '
    .[] | if (.head_sha | type == "string" and test("\\A[0-9a-f]{40}\\z"))
      and (.path | type == "string") and (.event | type == "string")
      and (.head_branch | type == "string")
    then select(.head_branch == "main" and (.event == "schedule" or .event == "workflow_dispatch")
      and (.path == ".github/workflows/nightly.yml" or .path == ".github/workflows/release.yml"
        or .path == ".github/workflows/main-full-run.yml"))
      | "\(.head_sha) \(.id)" else error("malformed workflow run") end'
}

# With a preloaded index the fallback only reads jobs for commits that have runs.
newest_full_run() {
  local sha="$1" index runs run list rows checks=""
  if test "$#" = 2; then
    index="$2"
  else
    index="$(full_runs "actions/runs?head_sha=${sha}&branch=main")" || return 1
  fi
  runs="$(awk -v sha="$sha" '$1 == sha { print $2 }' <<< "$index")" || return 1
  for run in $runs; do
    list="$(github_list "actions/runs/${run}/jobs?filter=all" jobs)" || return 1
    # GitHub may not have created Check yet. Group by attempt so a previous Check
    # cannot stand in for a cancelled or unfinished rerun.
    rows="$(jq -rs --arg sha "$sha" --arg run "$run" '
      map(if (.name | type == "string") and (.head_sha | type == "string" and test("\\A[0-9a-f]{40}\\z"))
            and (.run_attempt | type == "number" and . > 0 and floor == .)
          then select(.head_sha == $sha and (.name | startswith("Full run / ")))
          else error("malformed job") end)
      | group_by(.run_attempt)[]
      | if any(.[]; .name == "Full run / Check") then .[] | select(.name == "Full run / Check")
        else .[] | .conclusion = "incomplete" end
      | '"${full_run_row}" <<< "$list" 2> /dev/null)" \
      || {
        echo "::error::GitHub lists a full-run job on ${sha} without a valid status, end time, conclusion or URL, or with an invalid attempt; the gate does not decide on it." >&2
        return 1
      }
    checks+="${rows}"$'\n'
  done
  printf '%s\n' "$checks" | sed '/^$/d' | sort | awk '
    # Among the runs that ended last, a non-success wins: a tie never lets a pass hide a later failure.
    $1 != last { last = $1; pick = $0; next }
    $2 != "success" { pick = $0 }
    END { if (last != "") print pick }'
}

if test "${BASH_SOURCE[0]}" = "$0"; then
  set -euo pipefail
  test "${1:-}" = head || { echo "::error::Usage: full-run-verdict.sh head"; exit 1; }
  test "$GITHUB_REF" = refs/heads/main \
    || { echo "::error::The nightly asks for a commit of main, not ${GITHUB_REF}."; exit 1; }
  latest="$(newest_full_run "$GITHUB_SHA")" || exit 1
  echo "Newest full run on ${GITHUB_SHA}: ${latest:-none}"
  conclusion="$(cut -d ' ' -f 2 <<< "$latest")"
  echo "head_has_full_run=$(test "$conclusion" = success && echo true || echo false)" >> "$GITHUB_OUTPUT"
fi

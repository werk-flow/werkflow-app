#!/usr/bin/env bash
# The CI queue check of .github/workflows/health.yml: how long ci.yml's jobs waited for a runner
# over the past 7 days, for pull request runs and for pushes to main, and how long Fast and the browser shards took.
# Usage: ci-queue.sh <queue ceiling in minutes> <Fast ceiling in minutes> <Browser ceiling in minutes>
#
# A job's queue is started_at - created_at; a job that never got a runner is left out. The step
# summary gets p50 and p90 per kind, and the check fails when either p90 exceeds the ceiling, so a
# rise reaches the weekly health issue (werk-flow/werkflow-planning#291 measured the baseline).
# Fast is the longest job of every pull request, and it doubled in four weeks before anybody asked
# (werk-flow/werkflow-planning#1228). The check also fails when the median of its passed pull request
# jobs exceeds the second ceiling. It judges the week, so no pull request fails for the growth.
# A browser shard past its job timeout fails a queue run, so the check also fails when the longest
# one of the week's full runs of main (nightly, release and main-full-run), which run every shard,
# exceeds the third. Minutes round up to a tenth, so a time over its ceiling never counts as equal to it.
# BREAK_CHECK=ci-queue lowers every ceiling below zero, to prove that a rise fails this step.
# Needs GH_TOKEN with actions: read, and GITHUB_REPOSITORY. Reads only run metadata of a public repository.
set -euo pipefail

ceiling="$1"
fast_ceiling="$2"
browser_ceiling="$3"
check=ci-queue
if test "${BREAK_CHECK:-}" = "$check"; then
  echo "::warning title=${check}::Manual proof run: the ceilings are below zero."
  ceiling=-1
  fast_ceiling=-1
  browser_ceiling=-1
fi

# jq, not GNU date --date, so the unit test runs on macOS too.
since="$(jq --null-input --raw-output 'now - 7 * 86400 | strftime("%Y-%m-%dT%H:%M:%SZ")')"
workflow_runs="repos/${GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs?created=>=${since}&per_page=100"

# Runs `gh api <arguments>` into <file>, and asks again twice after a failure, CI_QUEUE_RETRY_SECONDS
# (default 30) and twice that apart: GitHub's 502s pass, and a single one failed the whole check twice.
# Any failure counts, as a 502 on a later page reaches gh as unparsable JSON, without its status.
api() {
  local file="$1" attempt errors
  shift
  for attempt in 1 2 3; do
    if errors="$(gh api "$@" 2>&1 > "$file")"; then return 0; fi
    echo "$errors" >&2
    if test "$attempt" = 3; then return 1; fi
    echo "Asking GitHub again." >&2
    sleep "$((attempt * ${CI_QUEUE_RETRY_SECONDS:-30}))"
  done
}

# Writes "queue <seconds>" for each job of one run that got a runner, and "fast <seconds>" for its
# passed Fast and "browser <seconds> <name>" for each browser shard, one per line, to <folder>/<run>.
run_times() {
  api "$1/$2" --paginate "repos/${GITHUB_REPOSITORY}/actions/runs/${2}/jobs?filter=all&per_page=100" \
    --jq '.jobs[] | select(.runner_name != null and .runner_name != "" and .started_at != null)
      | (.started_at | fromdateiso8601) as $start
      | ($start - (.created_at | fromdateiso8601) | select(. >= 0) | "queue \(.)"),
        (select(.name == "Fast" and .conclusion == "success")
          | "fast \((.completed_at | fromdateiso8601) - $start)"),
        (select(.completed_at != null and (.name // "" | test("(^| / )Browser [0-9]+$")))
          | "browser \((.completed_at | fromdateiso8601) - $start) \(.name | sub("^.* / "; ""))")'
}
export -f api run_times
export GITHUB_REPOSITORY

# Lists one kind's runs into <work>/<kind>.runs and the job times of at most MAX_RUNS of them into
# <work>/<kind>/, eight runs at a time. All workflows share the 1,000 requests an hour of
# GITHUB_TOKEN, and the week to 24 December 2026 had 1,160 runs of ci.yml. The sample is random, with
# a fixed seed: every n-th run could meet only the short ones. A failed request fails the check: a
# missing run could hold the longest waits. Its exit code 255 stops xargs from starting more runs, so
# an outage fails fast instead of timing out.
MAX_RUNS=250
measure() {
  mkdir "$work/$1"
  api "$work/$1.runs" --paginate "$2" --jq '.workflow_runs[].id'
  awk 'BEGIN { srand(1) } { print rand(), $0 }' "$work/$1.runs" | sort -n \
    | awk -v max="$MAX_RUNS" 'NR <= max { print $2 }' \
    | xargs --no-run-if-empty --max-procs 8 --max-args 1 bash -c 'run_times "$0" "$1" || exit 255' "$work/$1"
}

# How many runs of one kind were read, and of how many when not all.
runs_read() {
  local read all
  read="$(find "$work/$1" -type f | wc -l | tr -d ' ')"
  all="$(wc -l < "$work/$1.runs" | tr -d ' ')"
  if test "$read" = "$all"; then echo "$all"; else echo "$read of $all"; fi
}

# "<jobs> <p50> <p90>" of one kind's times, `queue` or `fast`, in minutes with one decimal by nearest rank; "0 - -" without any.
# Fast's p50 is judged, so it is the true median: of an even number, the mean of the middle two.
summary() {
  find "$work/$1" -type f -exec cat {} + | sed -n "s/^$2 //p" | jq --slurp --raw-output --arg kind "$2" 'sort as $s | ($s | length) as $n
    | def minutes: . / 6 | ceil / 10;
    def at($p): $s[([(($n * $p / 100) | ceil) - 1, 0] | max)];
    def median: ($s[(($n - 1) / 2 | floor)] + $s[($n / 2 | floor)]) / 2;
    if $n == 0 then "0 - -"
    else "\($n) \((if $kind == "fast" then median else at(50) end) | minutes) \(at(90) | minutes)" end'
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
measure pull_requests "${workflow_runs}&event=pull_request"
measure main "${workflow_runs}&event=push&branch=main"
full_run_workflows=(nightly release main-full-run)
for workflow in "${full_run_workflows[@]}"; do
  measure "$workflow" "${workflow_runs/ci.yml/${workflow}.yml}&branch=main"
done
pr_runs="$(runs_read pull_requests)"
main_runs="$(runs_read main)"
pull_requests="$(summary pull_requests queue)"
main="$(summary main queue)"
fast="$(summary pull_requests fast)"
read -r pr_jobs pr_p50 pr_p90 <<< "$pull_requests"
read -r main_jobs main_p50 main_p90 <<< "$main"
read -r fast_jobs fast_p50 fast_p90 <<< "$fast"
# "<minutes> <name>" of the longest browser shard, or "- -" when no full run ran one.
longest="$(find "${full_run_workflows[@]/#/$work/}" -type f -exec cat {} + | sed -n 's/^browser //p' | jq --raw-input --null-input --raw-output \
  '[inputs | capture("^(?<seconds>[0-9]+) (?<name>.*)$") | .seconds |= tonumber] | max_by(.seconds)
    | if . == null then "- -" else "\(.seconds / 6 | ceil / 10) \(.name)" end')"
read -r browser_max browser_name <<< "$longest"

report="$(printf '### CI queue since %s\n\n| Kind | Runs | Jobs | Queue p50 | Queue p90 |\n| --- | --- | --- | --- | --- |\n| Pull requests | %s | %s | %s min | %s min |\n| Pushes to main | %s | %s | %s min | %s min |\n\nA job queues from its creation until a runner starts it. The check fails above %s min at p90.\n\nFast passed in %s pull request jobs, with a p50 of %s min and a p90 of %s min. The check fails above %s min at p50.\n\nThe longest browser shard of the full runs of main took %s min (%s). The check fails above %s min.\n' \
  "$since" "$pr_runs" "$pr_jobs" "$pr_p50" "$pr_p90" "$main_runs" "$main_jobs" "$main_p50" "$main_p90" "$ceiling" \
  "$fast_jobs" "$fast_p50" "$fast_p90" "$fast_ceiling" "$browser_max" "$browser_name" "$browser_ceiling")"
echo "$report"
echo "$report" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"

above() {
  test "$1" != - && jq --null-input --exit-status --argjson value "$1" --argjson ceiling "$2" '$value > $ceiling' > /dev/null
}
failed=()
if above "$pr_p90" "$ceiling"; then failed+=("pull requests ${pr_p90} min"); fi
if above "$main_p90" "$ceiling"; then failed+=("pushes to main ${main_p90} min"); fi
if test "${#failed[@]}" -gt 0; then
  message="$(printf '%s; ' "${failed[@]}")"
  echo "::error title=${check}::CI jobs waited longer for a runner than ${ceiling} min at p90: ${message%; }."
fi
if above "$fast_p50" "$fast_ceiling"; then
  failed+=("Fast ${fast_p50} min")
  echo "::error title=${check}::Fast took longer than ${fast_ceiling} min at p50 of this week's pull request jobs: ${fast_p50} min. The groups in each run's ci-result-fast artifact show which one grew."
fi
if above "$browser_max" "$browser_ceiling"; then
  failed+=("${browser_name} ${browser_max} min")
  echo "::error title=${check}::${browser_name} took ${browser_max} min in a full run of main this week, above ${browser_ceiling} min and near its job timeout: refresh lib/testing/selection/group-durations.json, raise MAX_SHARDS or split the longest group."
fi
if test "${#failed[@]}" -gt 0; then exit 1; fi
echo "${check}: ok"

#!/usr/bin/env bash
# Weekly CI queue check for health.yml. All five ceilings are in minutes:
# ci-queue.sh <runner p90> <Fast median> <browser max> <component max> <merge queue p90>
# BREAK_CHECK=ci-queue lowers every ceiling below zero to prove the check fails.
# Needs GITHUB_REPOSITORY and GH_TOKEN with actions: read and pull-requests: read.
set -euo pipefail

ceiling="$1"
fast_ceiling="$2"
browser_ceiling="$3"
component_ceiling="$4"
merge_ceiling="$5"
check=ci-queue
if test "${BREAK_CHECK:-}" = "$check"; then
  echo "::warning title=${check}::Manual proof run: the ceilings are below zero."
  ceiling=-1
  fast_ceiling=-1
  browser_ceiling=-1
  component_ceiling=-1
  merge_ceiling=-1
fi

# jq, not GNU date --date, so the unit test runs on macOS too.
window="$(jq -nr 'now | [(. - 7 * 86400), .] | map(todateiso8601) | join(" ")')"
read -r since until_time <<< "$window"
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
# passed Fast and "shard <seconds> <name>" for each finished browser or component job.
run_times() {
  api "$1/$2" --paginate "repos/${GITHUB_REPOSITORY}/actions/runs/${2}/jobs?filter=all&per_page=100" \
    --jq '.jobs[] | select(.runner_name != null and .runner_name != "" and .started_at != null)
      | (.started_at | fromdateiso8601) as $start
      | ($start - (.created_at | fromdateiso8601) | select(. >= 0) | "queue \(.)"),
        (select(.name == "Fast" and .conclusion == "success")
          | "fast \((.completed_at | fromdateiso8601) - $start)"),
        (select(.completed_at != null and (.name // "" | test("(^| / )(Browser|Component contracts) [0-9]+$")))
          | "shard \((.completed_at | fromdateiso8601) - $start) \(.name | sub("^.* / "; ""))")'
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
    | xargs -P 8 -n 1 bash -c 'test "$#" = 0 || run_times "$0" "$1" || exit 255' "$work/$1"
}

# How many runs of one kind were read, and of how many when not all.
runs_read() {
  local read all
  read="$(find "$work/$1" -type f | wc -l | tr -d ' ')"
  all="$(wc -l < "$work/$1.runs" | tr -d ' ')"
  if test "$read" = "$all"; then echo "$all"; else echo "$read of $all"; fi
}

# Measure from the first entry even if the PR left the queue and came back. A direct merge
# contributes a null. GitHub search stops at 1,000 results, so check the distinct PR count.
merge_waits() {
  api "$work/merges" graphql --paginate -f "search=repo:${GITHUB_REPOSITORY} is:pr base:main merged:${since}..${until_time}" -f query='
    query($search: String!, $endCursor: String) {
      search(query: $search, type: ISSUE, first: 100, after: $endCursor) {
        issueCount
        pageInfo { hasNextPage endCursor }
        nodes {
          ... on PullRequest {
            number
            mergedAt
            timelineItems(itemTypes: ADDED_TO_MERGE_QUEUE_EVENT, first: 1) {
              nodes { ... on AddedToMergeQueueEvent { createdAt } }
            }
          }
        }
      }
    }'
  jq -s '.[0].data.search.issueCount as $total
    | [.[].data.search.nodes[]] | unique_by(.number)
    | if length != $total then error("GitHub returned \(length) of \($total) merged PRs") else . end
    | .[] | if .timelineItems.nodes == [] then null
      else (.mergedAt | fromdateiso8601) - (.timelineItems.nodes[0].createdAt | fromdateiso8601) end' "$work/merges" || exit 1
}

# Count, p50, p90 and omissions. Round up to tenths of a minute so even one second over fails.
# Use nearest rank except for Fast's median, the mean of the middle two for an even sample.
summary() {
  jq -sr --arg kind "$1" '(map(select(. != null)) | sort) as $s | ($s | length) as $n
    | def minutes: . / 6 | ceil / 10;
    def at($p): $s[([(($n * $p / 100) | ceil) - 1, 0] | max)];
    def median: ($s[(($n - 1) / 2 | floor)] + $s[($n / 2 | floor)]) / 2;
    if $n == 0 then "0 - - \(length)"
    else "\($n) \((if $kind == "fast" then median else at(50) end) | minutes) \(at(90) | minutes) \(length - $n)" end'
}

job_summary() {
  find "$work/$1" -type f -exec cat {} + | sed -n "s/^$2 //p" | summary "$2"
}

# Count, minutes and name across all full runs of main, including jobs that timed out.
longest() {
  find "${full_run_workflows[@]/#/$work/}" -type f -exec cat {} + \
    | jq -Rnr --arg kind "$1" '[inputs | capture("^shard (?<seconds>[0-9]+) (?<name>.*)$")
        | select(.name | startswith($kind)) | .seconds |= tonumber]
      | max_by(.seconds) as $job
      | if $job == null then "0 - -" else "\(length) \($job.seconds / 6 | ceil / 10) \($job.name)" end'
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
merge_waits > "$work/waits"
merges="$(summary merge < "$work/waits")"
read -r merge_count merge_p50 merge_p90 excluded <<< "$merges"
measure pull_requests "${workflow_runs}&event=pull_request"
measure main "${workflow_runs}&event=push&branch=main"
full_run_workflows=(nightly release main-full-run)
for workflow in "${full_run_workflows[@]}"; do
  measure "$workflow" "${workflow_runs/ci.yml/${workflow}.yml}&branch=main"
done
pr_runs="$(runs_read pull_requests)"
main_runs="$(runs_read main)"
pull_requests="$(job_summary pull_requests queue)"
main="$(job_summary main queue)"
fast="$(job_summary pull_requests fast)"
read -r pr_jobs pr_p50 pr_p90 _ <<< "$pull_requests"
read -r main_jobs main_p50 main_p90 _ <<< "$main"
read -r fast_jobs fast_p50 fast_p90 _ <<< "$fast"
browser="$(longest Browser)"
component="$(longest 'Component contracts')"
read -r _ browser_max browser_name <<< "$browser"
read -r component_count component_max component_name <<< "$component"

report="$(cat <<EOF
### CI queue since $since

| Kind | Runs | Jobs | Queue p50 | Queue p90 |
| --- | --- | --- | --- | --- |
| Pull requests | $pr_runs | $pr_jobs | $pr_p50 min | $pr_p90 min |
| Pushes to main | $main_runs | $main_jobs | $main_p50 min | $main_p90 min |

A job queues from its creation until a runner starts it. The check fails above $ceiling min at p90.

Fast passed in $fast_jobs pull request jobs, with a p50 of $fast_p50 min and a p90 of $fast_p90 min. The check fails above $fast_ceiling min at p50.

The longest browser shard of the full runs of main took $browser_max min ($browser_name). The check fails above $browser_ceiling min.

The longest of $component_count component jobs took $component_max min ($component_name). The check fails above $component_ceiling min.

From first queue entry to main, $merge_count PRs had p50 $merge_p50 min, p90 $merge_p90 min. Excluded $excluded without a queue entry. The check fails above $merge_ceiling min at p90.
EOF
)"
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
if above "$component_max" "$component_ceiling"; then
  failed+=("${component_name} ${component_max} min")
  echo "::error title=${check}::${component_name} took ${component_max} min in a full run of main this week, above ${component_ceiling} min. Run scripts/refresh-group-durations.ts or split the area."
fi
if above "$merge_p90" "$merge_ceiling"; then
  failed+=("Merge queue ${merge_p90} min")
  echo "::error title=${check}::Merge queue p90 was ${merge_p90} min from first queue entry to main, above ${merge_ceiling} min."
fi
if test "${#failed[@]}" -gt 0; then exit 1; fi
echo "${check}: ok"

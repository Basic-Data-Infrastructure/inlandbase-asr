#!/usr/bin/env bash
# Refuses a deploy of a commit whose CI is red or did not finish.
#
# Usage: check-commit-ci-green.sh <40-hex commit sha>
#
# Reads only repos/$GITHUB_REPOSITORY/commits/<sha>/check-runs: the commit it is
# given, never a branch, HEAD or main. Each check run is
#   green       completed with success, neutral or skipped
#   red         completed with failure, timed_out or startup_failure
#   no verdict  anything else (queued, in progress, cancelled, action_required, ...)
# Any red gives 1. Otherwise any no-verdict run, or no successful run at all (none, or
# only skipped and neutral ones), gives 2: a commit on which no CI ran is not a passing commit.
#
# Needs: gh, jq, GITHUB_REPOSITORY, and GH_TOKEN or GITHUB_TOKEN for gh.
set -uo pipefail

. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

USAGE="usage: check-commit-ci-green.sh <40-hex commit sha>"

[ "$#" -eq 1 ] || no_verdict "$USAGE" "$CONTRACT"
sha="$1"
[[ "$sha" =~ ^[0-9a-fA-F]{40}$ ]] || no_verdict "not a 40-hex commit sha: $sha" "$USAGE" "$CONTRACT"
require_jq
require_repository

gh_json "check runs of $sha" --paginate "repos/$GITHUB_REPOSITORY/commits/$sha/check-runs"

# One line per run: <class>, name, status/conclusion, url, tab separated. --paginate
# emits one JSON document per page, hence -s.
runs="$(printf '%s' "$GH_JSON" | jq -r -s '
  [.[] | .check_runs? // empty | .[]]
  | .[]
  | (if .status == "completed" and (.conclusion | IN("success", "neutral", "skipped")) then "green"
     elif .status == "completed" and (.conclusion | IN("failure", "timed_out", "startup_failure")) then "red"
     else "none" end) as $class
  | [$class, .name, "\(.status)/\(.conclusion // "-")", (.html_url // "-")]
  | @tsv')" || no_verdict "unexpected check-runs response for $sha"

# runs_of <class>: the lines of runs whose class is <class>.
runs_of() {
  printf '%s\n' "$runs" | awk -F'\t' -v class="$1" '$1 == class'
}

# print_runs <lines>: one indented "name (status/conclusion): url" line per run.
print_runs() {
  printf '%s\n' "$1" | awk -F'\t' '{ print "  " $2 " (" $3 "): " $4 }'
}

red="$(runs_of red)"
no_verdict_runs="$(runs_of none)"
greens="$(runs_of green | wc -l | tr -d ' ')"
# A skipped or neutral run is not a red, but a commit whose every run was skipped or neutral
# ran no CI: only a success counts as CI having run.
successes="$(runs_of green | awk -F'\t' '$3 == "completed/success"' | wc -l | tr -d ' ')"

if [ -n "$red" ]; then
  echo "verdict: red"
  echo "CI is red for $sha:"
  print_runs "$red"
  exit 1
fi

if [ -n "$no_verdict_runs" ]; then
  echo "verdict: none"
  echo "CI has no verdict for $sha yet; wait or re-run:"
  print_runs "$no_verdict_runs"
  exit 2
fi

if [ "$successes" -eq 0 ]; then
  no_verdict "no CI ran for this commit: $sha (no check run succeeded; skipped and neutral runs do not count)" "$CONTRACT"
fi

echo "verdict: green"
echo "CI is green for $sha ($greens check runs)"
exit 0

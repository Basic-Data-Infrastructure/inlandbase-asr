#!/usr/bin/env bash
# Refuses a promotion while the latest nightly run is red and nobody has explained the red.
#
# Usage: check-nightly-green-or-explained.sh      (no arguments)
#
# The nightly is a workflow_dispatch of NIGHTLY_WORKFLOW on main with no inputs (TDR-INLANDBASE-0025).
# The latest run is the newest completed one among the workflow's last 30 dispatch runs on
# main whose title is NIGHTLY_TITLE: the workflow's run-name gives a filtered run another
# title, so a filtered run never counts, and a manual run of the whole suite does.
#   success                                  green, exit 0, no Jira call
#   failure, timed_out, startup_failure      red, see below
#   anything else, or no run                 no verdict, exit 2
#
# A red run's signature is the set of its failed test ids (failed_tests_of_run). The red is
# explained, exit 0, when an open Taak labelled nightly-red either
#   subset    records a set (issue property nightly-red.failed-tests) that contains every
#             failed id, the failed set being non-empty, or
#   run link  has a remote link whose url is the run's html_url.
# Otherwise the red is unexplained, exit 1, and the output says how to explain it.
#
# Needs: gh, jq, curl, GITHUB_REPOSITORY, GH_TOKEN or GITHUB_TOKEN for gh and, once the
# run is red, JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN.
set -uo pipefail

NIGHTLY_WORKFLOW="test-automation-e2e.yml"
NIGHTLY_TITLE="test-automation-e2e"
PROPERTY="nightly-red.failed-tests"
JQL='project = COMP AND issuetype = Taak AND labels = "nightly-red" AND statusCategory != Done'

here="$(dirname "${BASH_SOURCE[0]}")"
. "$here/lib/common.sh"
. "$here/lib/nightly-failed-tests.sh"

[ "$#" -eq 0 ] || no_verdict "usage: check-nightly-green-or-explained.sh (takes no arguments)" "$CONTRACT"
require_jq
require_repository

gh_json "dispatch runs of $NIGHTLY_WORKFLOW" \
  "repos/$GITHUB_REPOSITORY/actions/workflows/$NIGHTLY_WORKFLOW/runs?branch=main&event=workflow_dispatch&status=completed&per_page=30"
run="$(printf '%s' "$GH_JSON" | jq -c --arg title "$NIGHTLY_TITLE" '[.workflow_runs[] | select(.display_title == $title)][0] // empty' 2>/dev/null)" \
  || no_verdict "unexpected workflow runs response for $NIGHTLY_WORKFLOW"
[ -n "$run" ] || no_verdict "no completed unfiltered run among the last 30 dispatch runs of $NIGHTLY_WORKFLOW on main"

run_id="$(printf '%s' "$run" | jq -r '.id')"
conclusion="$(printf '%s' "$run" | jq -r '.conclusion // "-"')"
run_url="$(printf '%s' "$run" | jq -r '.html_url // "-"')"

case "$conclusion" in
  success)
    echo "verdict: green"
    echo "latest nightly run of $NIGHTLY_WORKFLOW succeeded: $run_url"
    exit 0
    ;;
  failure | timed_out | startup_failure) ;;
  *) no_verdict "latest nightly run of $NIGHTLY_WORKFLOW ended $conclusion, which is no verdict: $run_url" ;;
esac

[ -n "${JIRA_BASE_URL:-}" ] || no_verdict "the nightly is red ($run_url) and JIRA_BASE_URL is not set, so the red cannot be checked for an explanation"
[ -n "${JIRA_EMAIL:-}" ] || no_verdict "the nightly is red ($run_url) and JIRA_EMAIL is not set, so the red cannot be checked for an explanation"
[ -n "${JIRA_API_TOKEN:-}" ] || no_verdict "the nightly is red ($run_url) and JIRA_API_TOKEN is not set, so the red cannot be checked for an explanation"
jira_base="$JIRA_BASE_URL"
jira_auth="$JIRA_EMAIL:$JIRA_API_TOKEN"

err="$(mktemp)"
trap 'rm -f "$err"' EXIT
failed_ids="$(failed_tests_of_run "$run_id" 2>"$err")" \
  || no_verdict "could not read the failed tests of run $run_id" "$(cat "$err")"
failed_json="$(printf '%s\n' "$failed_ids" | jq -R -s -c 'split("\n") | map(select(length > 0))')"

jira_get "the nightly-red Taak search" "/rest/api/3/search/jql" \
  --get --data-urlencode "jql=$JQL" --data-urlencode "fields=summary"
search="$JIRA_JSON"
# A further page of open Taaks could hold the explanation: that is no verdict, not a red.
printf '%s' "$search" | jq -e '(.nextPageToken // null) == null' >/dev/null 2>&1 \
  || no_verdict "more open nightly-red Taaks than one Jira search page holds, so the red cannot be fully checked" "$search"
keys="$(printf '%s' "$search" | jq -r 'if (.issues | type) == "array" then .issues[].key else error("no issues array") end')" \
  || no_verdict "unexpected Jira search response" "$search"

# explained_by_subset <key>: 0 when <key> records a set (the PROPERTY issue property) that
# contains every failed id, the failed set being non-empty; 1 otherwise. A read it cannot
# interpret ends the gate with no verdict, so call it directly, never in $(...).
explained_by_subset() {
  local key="$1" property recorded
  jira_get "the $PROPERTY property of $key" "/rest/api/3/issue/$key/properties/$PROPERTY"
  property="$JIRA_JSON"
  # A Taak without the property answers a 404 whose message says the property does not exist:
  # that records no set. Any other error body (a refused or failed read) is no verdict.
  recorded="$(printf '%s' "$property" | jq -c 'if (.value | type) == "array" then .value elif ((.errorMessages // []) | any(test("does not exist"))) then [] else error("unexpected property response") end' 2>/dev/null)" \
    || no_verdict "unexpected property response for $key" "$property"
  printf '%s' "$failed_json" | jq -e --argjson recorded "$recorded" 'length > 0 and (. - $recorded | length) == 0' >/dev/null
}

# explained_by_run_link <key>: 0 when <key> has a remote link whose url is the run's
# html_url; 1 otherwise. Like explained_by_subset, call it directly, never in $(...).
explained_by_run_link() {
  local key="$1" links linked
  jira_get "the remote links of $key" "/rest/api/3/issue/$key/remotelink"
  links="$JIRA_JSON"
  linked="$(printf '%s' "$links" | jq -r --arg url "$run_url" 'if type == "array" then any(.[]; .object.url == $url) else error("not an array") end')" \
    || no_verdict "unexpected remote link response for $key" "$links"
  [ "$linked" = "true" ]
}

for key in $keys; do
  if explained_by_subset "$key"; then
    echo "verdict: green"
    echo "red nightly run $run_url explained by $key (subset): its failed tests are all recorded on $key"
    exit 0
  fi
  if explained_by_run_link "$key"; then
    echo "verdict: green"
    echo "red nightly run $run_url explained by $key (run link): $key links to this run"
    exit 0
  fi
done

echo "verdict: red"
echo "the latest nightly run of $NIGHTLY_WORKFLOW is red and no open nightly-red Taak explains it"
echo "run: $run_url"
echo "failed tests:"
if [ "$failed_json" = "[]" ]; then
  echo "  (none found: the job log has no failed block; only a run link explains this red)"
else
  printf '%s' "$failed_json" | jq -r '.[] | "  " + .'
fi
if [ "$failed_json" != "[]" ]; then
  # Single quotes in a test title must survive the shell quoting of the printed body.
  body="${failed_json//\'/\'\\\'\'}"
  echo "to explain it, record the failed tests on an open Taak labelled nightly-red:"
  echo "  curl -X PUT -u \"\$JIRA_EMAIL:\$JIRA_API_TOKEN\" -H 'Content-Type: application/json' \\"
  echo "    \"\$JIRA_BASE_URL/rest/api/3/issue/<TAAK-KEY>/properties/$PROPERTY\" \\"
  echo "    -d '$body'"
fi
echo "or add the run url as a remote link on an open Taak labelled nightly-red: $run_url"
exit 1

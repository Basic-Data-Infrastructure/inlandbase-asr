#!/usr/bin/env bash
# Assemble the shared test-results site: one Allure report per suite, from the latest completed run of
# that suite's workflow on main, plus the index page. Called by .github/workflows/test-reports-publish.yml.
#
# A suite is regenerated only when its source run changed since the last publish. Publishing is
# triggered by every suite's workflow; regenerating the others each time would add a duplicate point
# to their history. The unchanged ones are carried over from STATE_DIR, which the workflow syncs
# with the state/ blob prefix before and after this script runs (COMP-1686; see
# test-reports-publish.yml — actions/cache before that, which is why callers still call it "state").
#
# Env: REPO (owner/name), GH_TOKEN (for `gh run list` below), STATE_DIR (synced with blob prefix
#      state/ by the workflow around this script — see test-reports-publish.yml), SITE_DIR (output),
#      ALLURE_VERSION, HISTORY_LIMIT, CI_REPORTS_STORAGE_ACCOUNT, CI_REPORTS_CONTAINER (the workflow
#      must already be az-logged-in; blob-helpers.sh below degrades gracefully if it is not).
set -euo pipefail

: "${REPO:?}" "${STATE_DIR:?}" "${SITE_DIR:?}" "${CI_REPORTS_STORAGE_ACCOUNT:?}" "${CI_REPORTS_CONTAINER:?}"
ALLURE_VERSION=${ALLURE_VERSION:-3.18.0}
HISTORY_LIMIT=${HISTORY_LIMIT:-30}
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=blob-helpers.sh
source "$here/blob-helpers.sh"

# dir | workflow file | results artifact | report title [| Allure groupBy]
# The results artifact is either the JUnit XML that .github/actions/test-report uploads, or an Allure
# results directory (allure-results/, optionally with a stories.json summary from enrich_allure.py).
# groupBy (comma-separated labels) replaces Allure's default suite tree.
#
# The Playwright HTML report (test-automation-e2e-playwright-html) is NOT inlined here (COMP-1477): it
# duplicates the same failure screenshots/traces the Allure report already carries, and the two together
# push the site past Azure Static Web Apps' 500 MB hard limit on a run with many failures, which fails
# every deploy until the next successful one. It stays a CI artifact only, linked from the site via
# run.json's `url` (COMP-1379's site/index.html).
#
# Each suite also gets a history.json (COMP-1480): the last 20 regenerated runs' finishedAt/sha/
# conclusion/stats, read back out of the cache before the rm -rf below and appended to, so the
# dashboard's recent-runs chart survives across publishes without re-downloading old artifacts. A
# carried-over run (unchanged run_id) adds no entry — one point per actual run, not per publish.
suites=(
  "asr-service|asr-service-ci.yml|asr-service-test-report-junit|asr-service"
  "asr-participant-portal|asr-participant-portal-ci.yml|asr-participant-portal-test-report-junit|asr-participant-portal"
  "asr-admin-portal|asr-admin-portal-ci.yml|asr-admin-portal-test-report-junit|asr-admin-portal"
  "browser-e2e|asr-service-browser-e2e.yml|asr-service-browser-e2e-test-report-junit|Browser e2e"
  "test-automation|test-automation-e2e.yml|test-automation-e2e-allure-results|test-automation e2e (preview)|epic,feature"
  "test-automation-smoke|test-automation-smoke.yml|test-automation-smoke-test-report-junit|test-automation smoke (preview)"
)

mkdir -p "$STATE_DIR/history" "$STATE_DIR/site" "$STATE_DIR/runs" "$SITE_DIR"

# The participant portal's suite was keyed `asr-frontend` until COMP-1535. Carry its cached report (with
# history.json), Allure trend and last-published run id across to the new key, so the rename costs the
# dashboard no history. Each item moves on its own, so a partial cache still carries what it has; once
# moved there is nothing left to move, so this is a no-op on every later publish. Drop it, and the legacy
# artifact name below, once a publish has run with it.
for legacy in site/asr-frontend history/asr-frontend.jsonl runs/asr-frontend; do
  current="${legacy/asr-frontend/asr-participant-portal}"
  if [ -e "$STATE_DIR/$legacy" ] && [ ! -e "$STATE_DIR/$current" ]; then
    mv "$STATE_DIR/$legacy" "$STATE_DIR/$current"
    echo "asr-participant-portal: carried the cached $legacy over to $current"
  fi
done

for entry in "${suites[@]}"; do
  IFS='|' read -r dir workflow artifact title group_by <<<"$entry"

  # Latest run on main that got as far as a verdict; a cancelled run has no complete reports.
  run=$(gh run list --repo "$REPO" --workflow "$workflow" --branch main --status completed --limit 20 \
          --json databaseId,headSha,updatedAt,url,conclusion,displayTitle \
          --jq '[.[] | select(.conclusion == "success" or .conclusion == "failure")][0] // empty')
  if [ -z "$run" ]; then
    echo "$dir: no completed run on main yet"
    continue
  fi
  run_id=$(jq -r .databaseId <<<"$run")

  # The latest known CI attempt, recorded regardless of whether it produced a usable report (COMP-1622).
  # Lets the site tell "nothing new happened" apart from "a newer run ran and produced nothing" (an
  # artifact-upload outage, a crash before the upload step, ...) instead of just silently aging run.json.
  mkdir -p "$STATE_DIR/site/$dir"
  jq -n --argjson run "$run" \
    '{runId: $run.databaseId, url: $run.url, conclusion: $run.conclusion, finishedAt: $run.updatedAt}' \
    >"$STATE_DIR/site/$dir/latest-attempt.json"

  # A playwright/ subfolder here predates COMP-1477 (the cache may still hold one from a run that was
  # published before that fix); drop it so a carried-over report never re-publishes it.
  rm -rf "$STATE_DIR/site/$dir/playwright"

  if [ "$(cat "$STATE_DIR/runs/$dir" 2>/dev/null)" = "$run_id" ] && [ -f "$STATE_DIR/site/$dir/index.html" ]; then
    echo "$dir: run $run_id already published; carrying the report over"
  else
    in=$(mktemp -d)
    # Runs made before COMP-1535 uploaded the participant portal's results as asr-frontend-test-report-junit.
    if ! download_run_artifact "$run_id" "$artifact" "$in" \
        && ! { [ "$dir" = asr-participant-portal ] \
               && download_run_artifact "$run_id" asr-frontend-test-report-junit "$in"; }; then
      rm -rf "$in"
      # No artifact for the latest run (e.g. COMP-1622: an Actions artifact-storage outage, or the
      # run crashed before uploading). Keep the last published report rather than dropping the suite
      # from the site entirely; latest-attempt.json above is what lets the page flag it as stale.
      if [ -f "$STATE_DIR/site/$dir/index.html" ]; then
        echo "$dir: run $run_id has no $artifact artifact; keeping the last published report (flagged stale)"
        cp -R "$STATE_DIR/site/$dir" "$SITE_DIR/$dir"
      else
        echo "$dir: run $run_id has no $artifact artifact, and nothing published yet to fall back on"
      fi
      continue
    fi
    # history.json (COMP-1480) is this script's own rolling record, separate from Allure's own
    # historyPath trend data above: it survives the rm -rf below because it is read back out first.
    run_history=$(mktemp)
    if [ -f "$STATE_DIR/site/$dir/history.json" ]; then
      cp "$STATE_DIR/site/$dir/history.json" "$run_history"
    else
      echo '[]' >"$run_history"
    fi
    rm -rf "$STATE_DIR/site/$dir"
    results="$in"
    [ -d "$in/allure-results" ] && results="$in/allure-results"
    group_json=""
    if [ -n "${group_by:-}" ]; then
      group_json=", \"groupBy\": $(jq -cn --arg g "$group_by" '$g | split(",")')"
    fi
    cat >"$in/allurerc.json" <<EOF
{
  "name": "$title",
  "output": "$STATE_DIR/site/$dir",
  "historyPath": "$STATE_DIR/history/$dir.jsonl",
  "plugins": { "awesome": { "options": { "singleFile": true, "reportName": "$title"$group_json } } }
}
EOF
    npx --yes "allure@$ALLURE_VERSION" generate "$results" --config "$in/allurerc.json" --history-limit "$HISTORY_LIMIT"
    if [ -f "$in/stories.json" ]; then
      cp "$in/stories.json" "$STATE_DIR/site/$dir/stories.json"
    fi
    jq '{finishedAt: .updatedAt, sha: .headSha, conclusion, url, runId: .databaseId, title: .displayTitle}' <<<"$run" \
      >"$STATE_DIR/site/$dir/run.json"
    stats=$(jq -c '.stats // {}' "$STATE_DIR/site/$dir/summary.json" 2>/dev/null || echo '{}')
    jq --argjson run "$run" --argjson stats "$stats" \
      '. + [{finishedAt: $run.updatedAt, sha: ($run.headSha[0:8]), conclusion: $run.conclusion,
             runId: $run.databaseId, stats: $stats}]
       | unique_by(.runId) | sort_by(.finishedAt) | .[-20:]' \
      "$run_history" >"$STATE_DIR/site/$dir/history.json"
    rm -f "$run_history"
    echo "$run_id" >"$STATE_DIR/runs/$dir"
    rm -rf "$in"
    echo "$dir: generated from run $run_id"
  fi

  cp -R "$STATE_DIR/site/$dir" "$SITE_DIR/$dir"
done

cp "$here/site/index.html" "$here/site/staticwebapp.config.json" "$SITE_DIR/"
# Milestone coverage (COMP-1482): milestone-stories.json is a manually-refreshed Jira snapshot (CI has
# no Jira credentials); browserstack-cases.json's `stories` keys are the ones with >=1 imported test
# case. The site joins the two client-side — see index.html.
cp "$here/milestone-stories.json" "$here/browserstack-cases.json" "$SITE_DIR/"
echo "site assembled in $SITE_DIR"

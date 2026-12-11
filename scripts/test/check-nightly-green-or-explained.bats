#!/usr/bin/env bats
# scripts/ci/check-nightly-green-or-explained.sh: the verdict on the latest nightly run,
# and whether an open nightly-red Taak explains a red. gh and curl are stubbed
# (ci-gates/stubs/): a route file maps each request path to a recorded response under
# ci-gates/fixtures/, and every call lands in STUB_LOG.
#
# Fixtures: the red run is 9001. Its job log lists failed tests A and C (job-log-a-and-c),
# only A (job-log-a), only C (job-log-c) or none (job-log-none); the flaky test D is in the
# logs that have one and never counts. The Taak NIGHT-1 records {A, B}.
#
# Run: nix-shell -p bats jq python3 --run 'bats scripts/test/'

load hermetic-stubs

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRIPT="$REPO_ROOT/scripts/ci/check-nightly-green-or-explained.sh"
  RUN_URL="https://github.com/Basic-Data-Infrastructure/CNCL-BDI/actions/runs/9001"
  A="tests/demo/alpha.test.ts › Alpha suite › first scenario"
  C="tests/demo/gamma.test.ts › Gamma suite › third scenario"
  D="tests/demo/delta.test.ts › Delta suite › flaky scenario"
  export STUB_LOG="$BATS_TEST_TMPDIR/stub.log"
  export STUB_ROUTES="$BATS_TEST_TMPDIR/routes"
  : >"$STUB_LOG"
  : >"$STUB_ROUTES"
  export GITHUB_REPOSITORY="owner/repo"
  export JIRA_BASE_URL="https://jira.example.test"
  export JIRA_EMAIL="gate@example.test"
  export JIRA_API_TOKEN="not-a-real-token"
  export PATH="$BATS_TEST_DIRNAME/ci-gates/stubs:$PATH"
  hermetic_stubs "$BATS_TEST_DIRNAME/ci-gates/stubs"
}

NIGHTLY='*actions/workflows/test-automation-e2e.yml/runs?branch=main&event=workflow_dispatch&status=completed*'

# The workflow's completed dispatch runs on main answer with the given fixture.
nightly_run() {
  echo "$NIGHTLY $1" >>"$STUB_ROUTES"
}

# A red run 9001 whose job log is $1; Jira answers search $2, property $3, remote links $4.
red_run_with() {
  nightly_run runs-red.json
  {
    echo "*actions/runs/9001/jobs* jobs-red.json"
    echo "*actions/jobs/501/logs $1"
    echo "*/rest/api/3/search/jql $2"
    echo "*/issue/NIGHT-1/properties/nightly-red.failed-tests $3"
    echo "*/issue/NIGHT-1/remotelink $4"
  } >>"$STUB_ROUTES"
}

# --- green and which run is the nightly ------------------------------------------------------

@test "a green latest nightly run: exit 0 and Jira is never called" {
  nightly_run runs-success.json
  run "$SCRIPT"
  [ "$status" -eq 0 ]
  [ "${lines[0]}" = "verdict: green" ]
  ! grep -q '^curl ' "$STUB_LOG"
}

@test "a red nightly run under a newer green filtered run is red, and the check asks for dispatch runs on main" {
  # Routes match top to bottom, so this list answers before the one red_run_with adds.
  nightly_run runs-filtered-green-then-red.json
  red_run_with job-log-a-and-c.txt search-empty.json property-missing.json remotelinks-none.json
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  [ "${lines[0]}" = "verdict: red" ]
  [[ "$output" == *"run: $RUN_URL"* ]]
  grep '^gh ' "$STUB_LOG" | grep -q 'event=workflow_dispatch'
  grep '^gh ' "$STUB_LOG" | grep -q 'branch=main'
}

@test "the check reads a window of the last 30 dispatch runs" {
  nightly_run runs-success.json
  run "$SCRIPT"
  [ "$status" -eq 0 ]
  grep '^gh ' "$STUB_LOG" | grep -q 'per_page=30'
}

@test "two unfiltered runs: the newest decides, a newer green over an older red is green" {
  nightly_run runs-newer-green-older-red.json
  run "$SCRIPT"
  [ "$status" -eq 0 ]
  [ "${lines[0]}" = "verdict: green" ]
  [[ "$output" == *"runs/9002"* ]]
}

@test "two unfiltered runs: the newest decides, a newer red over an older green is red" {
  nightly_run runs-newer-red-older-green.json
  red_run_with job-log-a-and-c.txt search-empty.json property-missing.json remotelinks-none.json
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  [ "${lines[0]}" = "verdict: red" ]
  [[ "$output" == *"run: $RUN_URL"* ]]
}

@test "only filtered runs: exit 2, a green filtered run is never the nightly's verdict" {
  nightly_run runs-filtered-only.json
  run "$SCRIPT"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
}

# --- the parser ------------------------------------------------------------------------

@test "parser: the recorded log yields exactly the two failed tests as ids" {
  echo "*actions/runs/9001/jobs* jobs-red.json" >>"$STUB_ROUTES"
  echo "*actions/jobs/501/logs job-log-a-and-c.txt" >>"$STUB_ROUTES"
  source "$REPO_ROOT/scripts/ci/lib/nightly-failed-tests.sh"
  run failed_tests_of_run 9001
  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n%s' "$A" "$C")" ]
  [[ "$output" != *"$D"* ]]
  [[ "$output" != *"[chromium]"* ]]
  [[ "$output" != *"2026-11-13"* ]]
  [[ "$output" != *":18:3"* ]]
}

@test "parser: failed_tests_of_run reads the log of each red job only" {
  echo "*actions/runs/9001/jobs* jobs-red.json" >>"$STUB_ROUTES"
  echo "*actions/jobs/501/logs job-log-a-and-c.txt" >>"$STUB_ROUTES"
  source "$REPO_ROOT/scripts/ci/lib/nightly-failed-tests.sh"
  run failed_tests_of_run 9001
  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n%s' "$A" "$C")" ]
  grep -q 'jobs/501/logs' "$STUB_LOG"
  ! grep -q 'jobs/502/logs' "$STUB_LOG"
}

@test "parser: a log with no failed block yields the empty set" {
  echo "*actions/runs/9001/jobs* jobs-red.json" >>"$STUB_ROUTES"
  echo "*actions/jobs/501/logs job-log-none.txt" >>"$STUB_ROUTES"
  source "$REPO_ROOT/scripts/ci/lib/nightly-failed-tests.sh"
  run failed_tests_of_run 9001
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

# --- explained -------------------------------------------------------------------------

@test "explained by subset: failed {A} against a Taak recording {A, B} gives 0, naming the Taak and subset" {
  red_run_with job-log-a.txt search-one.json property-ab.json remotelinks-none.json
  run "$SCRIPT"
  [ "$status" -eq 0 ]
  [[ "$output" == *"NIGHT-1"* ]]
  [[ "$output" == *"subset"* ]]
}

@test "explained by run link: failed {C}, recorded nowhere, gives 0 when a Taak links the run" {
  red_run_with job-log-c.txt search-one.json property-ab.json remotelinks-run.json
  run "$SCRIPT"
  [ "$status" -eq 0 ]
  [[ "$output" == *"NIGHT-1"* ]]
  [[ "$output" == *"run link"* ]]
}

@test "a Taak without the property still explains by run link" {
  red_run_with job-log-c.txt search-one.json property-missing.json remotelinks-run.json
  run "$SCRIPT"
  [ "$status" -eq 0 ]
  [[ "$output" == *"run link"* ]]
}

# --- unexplained -----------------------------------------------------------------------

assert_unexplained() {
  [ "$status" -eq 1 ]
  [ "${lines[0]}" = "verdict: red" ]
  [[ "$output" == *"$RUN_URL"* ]]
  [[ "$output" == *"curl -X PUT"* ]]
  [[ "$output" == *"nightly-red.failed-tests"* ]]
  grep '^curl ' "$STUB_LOG" | grep -q 'statusCategory != Done'
  grep '^curl ' "$STUB_LOG" | grep -q 'labels = "nightly-red"'
}

@test "unexplained: no open nightly-red Taak" {
  red_run_with job-log-a-and-c.txt search-empty.json property-ab.json remotelinks-none.json
  run "$SCRIPT"
  assert_unexplained
  [[ "$output" == *"$A"* ]]
  [[ "$output" == *"$C"* ]]
}

@test "unexplained: failed {A, C} is not a subset of the recorded {A, B}, and no link" {
  red_run_with job-log-a-and-c.txt search-one.json property-ab.json remotelinks-none.json
  run "$SCRIPT"
  assert_unexplained
  [[ "$output" == *"$A"* ]]
  [[ "$output" == *"$C"* ]]
  [[ "$output" != *"$D"* ]]
}

@test "unexplained: an empty failed set never matches by subset" {
  red_run_with job-log-none.txt search-one.json property-ab.json remotelinks-none.json
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  [ "${lines[0]}" = "verdict: red" ]
  [[ "$output" == *"only a run link explains"* ]]
  [[ "$output" != *"curl -X PUT"* ]]
  [[ "$output" == *"remote link"* ]]
}

@test "unexplained: a single quote in a test title stays pasteable in the printed body" {
  red_run_with job-log-quote.txt search-one.json property-ab.json remotelinks-none.json
  run "$SCRIPT"
  assert_unexplained
  [[ "$output" == *"user'\\''s scenario"* ]]
}

@test "a further Jira search page: exit 2, not a red" {
  red_run_with job-log-c.txt search-paged.json property-ab.json remotelinks-none.json
  run "$SCRIPT"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
}

@test "unexplained: a link to another run does not explain this one" {
  red_run_with job-log-c.txt search-one.json property-ab.json remotelinks-other.json
  run "$SCRIPT"
  assert_unexplained
}

# --- no verdict ------------------------------------------------------------------------

@test "no completed dispatch run: exit 2" {
  nightly_run runs-empty.json
  run "$SCRIPT"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
}

@test "a cancelled latest run: exit 2" {
  nightly_run runs-cancelled.json
  run "$SCRIPT"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
}

@test "JIRA_API_TOKEN unset while the nightly is red: exit 2" {
  red_run_with job-log-a.txt search-one.json property-ab.json remotelinks-none.json
  unset JIRA_API_TOKEN
  run "$SCRIPT"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
  [[ "$output" == *"JIRA_API_TOKEN"* ]]
}

@test "a failing gh: exit 2" {
  echo "*actions/workflows/* FAIL" >>"$STUB_ROUTES"
  run "$SCRIPT"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
}

@test "a failing gh while reading the job log: exit 2" {
  red_run_with job-log-a.txt search-one.json property-ab.json remotelinks-none.json
  echo "*actions/jobs/501/logs FAIL" | cat - "$STUB_ROUTES" >"$STUB_ROUTES.new"
  mv "$STUB_ROUTES.new" "$STUB_ROUTES"
  run "$SCRIPT"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
}

@test "a failing curl: exit 2" {
  red_run_with job-log-a.txt search-one.json property-ab.json remotelinks-none.json
  echo "*/rest/api/3/search/jql FAIL" | cat - "$STUB_ROUTES" >"$STUB_ROUTES.new"
  mv "$STUB_ROUTES.new" "$STUB_ROUTES"
  run "$SCRIPT"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
}

@test "a non-JSON answer from gh: exit 2" {
  nightly_run nonjson.txt
  run "$SCRIPT"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
}

@test "a refused property read (not the missing-property 404) is no verdict: exit 2" {
  red_run_with job-log-a.txt search-one.json property-forbidden.json remotelinks-none.json
  run "$SCRIPT"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
  [[ "$output" == *"permission"* ]]
}

@test "a non-JSON answer from Jira: exit 2" {
  red_run_with job-log-a.txt nonjson.txt property-ab.json remotelinks-none.json
  run "$SCRIPT"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
  [[ "$output" == *"Jira answered non-JSON for the nightly-red Taak search"* ]]
}

@test "jq missing from PATH: exit 2" {
  nightly_run runs-success.json
  tools="$BATS_TEST_TMPDIR/tools-without-jq"
  mkdir -p "$tools"
  for tool in bash env dirname awk wc tr sed sort cat mktemp rm; do
    ln -s "$(command -v "$tool")" "$tools/$tool"
  done
  PATH="$BATS_TEST_DIRNAME/ci-gates/stubs:$tools" run "$SCRIPT"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
  [[ "$output" == *"jq"* ]]
}

@test "any argument: exit 2, usage states the 0/1/2 contract" {
  nightly_run runs-success.json
  for args in "x" "--skip" "9001" "a b"; do
    # shellcheck disable=SC2086
    run "$SCRIPT" $args
    [ "$status" -eq 2 ]
    [[ "$output" == *"usage:"* ]]
    [[ "$output" == *"0 green, 1 completed red, 2 no verdict"* ]]
  done
  [ ! -s "$STUB_LOG" ]
}

# --- no skip ---------------------------------------------------------------------------

@test "no way to skip: the script reads only the allowed environment variables" {
  allowed="GITHUB_REPOSITORY GH_TOKEN GITHUB_TOKEN JIRA_BASE_URL JIRA_EMAIL JIRA_API_TOKEN"
  files=("$SCRIPT" "$REPO_ROOT/scripts/ci/lib/common.sh" "$REPO_ROOT/scripts/ci/lib/nightly-failed-tests.sh")
  # Names the scripts assign themselves, and the shell's own, are not environment reads.
  assigned="$(grep -hoE '^[[:space:]]*(local )?[A-Za-z_][A-Za-z0-9_]*=' "${files[@]}" | sed -E 's/^[[:space:]]*(local )?//; s/=$//' | sort -u)"
  read_vars="$(cat "${files[@]}" | grep -oE '\$\{?[A-Z][A-Z0-9_]*' | tr -d '${' | sort -u)"
  for name in $read_vars; do
    if grep -qx "$name" <<<"$assigned"; then continue; fi
    [ "$name" = BASH_SOURCE ] && continue
    [[ " $allowed " == *" $name "* ]] || { echo "unexpected environment read: $name"; false; }
  done
  # A self-referencing default (X="${X:-...}") and indirect ${!name} expansion are env reads in disguise.
  run grep -E '([A-Za-z_][A-Za-z0-9_]*)="?\$\{\1:-' "${files[@]}"
  [ "$status" -eq 1 ]
  run grep -F '${!' "${files[@]}"
  [ "$status" -eq 1 ]
  ! grep -iE 'skip|bypass|override|force' "${files[@]}" | grep -v 'skipped'
}

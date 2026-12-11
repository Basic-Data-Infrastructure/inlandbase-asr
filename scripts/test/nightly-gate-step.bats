#!/usr/bin/env bats
# scripts/ci/nightly-gate-step.sh and .github/workflows/nightly-gate.yml: the workflow step
# around the nightly gate (exit code, verdict and summary outputs) and the workflow's
# read-only shape. gh and curl are stubbed (ci-gates/stubs/) exactly as in
# check-nightly-green-or-explained.bats; Jira is never reached.
#
# Run: nix-shell -p bats jq yq-go --run 'bats scripts/test/'

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  # The step finds its gate and lib/ beside itself, so each test runs a private copy of
  # scripts/ci; a stand-in gate replaces the copy's gate and never the real one.
  CI="$BATS_TEST_TMPDIR/ci"
  cp -R "$REPO_ROOT/scripts/ci" "$CI"
  SCRIPT="$CI/nightly-gate-step.sh"
  WORKFLOW="$REPO_ROOT/.github/workflows/nightly-gate.yml"
  A="tests/demo/alpha.test.ts › Alpha suite › first scenario"
  C="tests/demo/gamma.test.ts › Gamma suite › third scenario"
  export STUB_LOG="$BATS_TEST_TMPDIR/stub.log"
  export STUB_ROUTES="$BATS_TEST_TMPDIR/routes"
  export GITHUB_OUTPUT="$BATS_TEST_TMPDIR/github_output"
  export GITHUB_STEP_SUMMARY="$BATS_TEST_TMPDIR/step_summary"
  : >"$STUB_LOG"
  : >"$STUB_ROUTES"
  : >"$GITHUB_OUTPUT"
  : >"$GITHUB_STEP_SUMMARY"
  export GITHUB_REPOSITORY="owner/repo"
  export JIRA_BASE_URL="https://jira.example.test"
  export JIRA_EMAIL="gate@example.test"
  export JIRA_API_TOKEN="not-a-real-token"
  export PATH="$BATS_TEST_DIRNAME/ci-gates/stubs:$PATH"
}

NIGHTLY='*actions/workflows/test-automation-e2e.yml/runs?branch=main&event=workflow_dispatch&status=completed*'

nightly_run() {
  echo "$NIGHTLY $1" >>"$STUB_ROUTES"
}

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

# The keys of $GITHUB_OUTPUT, one per line; a `key<<DELIM` block's body is skipped.
output_keys() {
  awk '
    delim != "" { if ($0 == delim) delim = ""; next }
    /^[^=<]+<</ { split($0, p, "<<"); print p[1]; delim = substr($0, length(p[1]) + 3); next }
    /^[^=]+=/ { print substr($0, 1, index($0, "=") - 1); next }
    { print "MALFORMED:" $0 }
  ' "$GITHUB_OUTPUT"
}

# A gate stand-in in the copy, beside the step: prints $2 and exits with status $1. Call it
# directly, never in a pipe, so its exports reach the test.
fake_gate() {
  local gate="$CI/check-nightly-green-or-explained.sh"
  printf '#!/usr/bin/env bash\ncat "$GATE_OUTPUT_FILE"\nexit "$GATE_STATUS"\n' >"$gate"
  chmod +x "$gate"
  export GATE_OUTPUT_FILE="$BATS_TEST_TMPDIR/gate-output"
  export GATE_STATUS="$1"
  printf '%s\n' "$2" >"$GATE_OUTPUT_FILE"
}

# Assertions that something is absent. A bare `! grep` is no assertion unless it is the last
# line of a test; these check grep's own status, so an unreadable file fails them too.
absent() {
  run grep -qF -- "$1" "$2"
  [ "$status" -eq 1 ]
}
absent_regex() {
  run grep -qE -- "$1" "$2"
  [ "$status" -eq 1 ]
}

# --- verdicts ------------------------------------------------------------------------------

@test "green: exit 0, verdict=green, the summary links the run" {
  nightly_run runs-success.json
  run "$SCRIPT"
  [ "$status" -eq 0 ]
  grep -qx 'verdict=green' "$GITHUB_OUTPUT"
  grep -q 'actions/runs/9002' "$GITHUB_STEP_SUMMARY"
  [ "$(output_keys)" = "$(printf 'verdict\nsummary')" ]
}

@test "red and unexplained: exit 1, verdict=red, the summary lists the failed tests, the log shows the reason" {
  red_run_with job-log-a-and-c.txt search-empty.json property-missing.json remotelinks-none.json
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  grep -qx 'verdict=red' "$GITHUB_OUTPUT"
  [[ "$output" == *"no open nightly-red Taak explains it"* ]]
  grep -qxF -- "- \`$A\`" "$GITHUB_STEP_SUMMARY"
  grep -qxF -- "- \`$C\`" "$GITHUB_STEP_SUMMARY"
}

@test "red with JIRA_BASE_URL unset: refusal, never 0, verdict=none, the log names the variable" {
  red_run_with job-log-a-and-c.txt search-empty.json property-missing.json remotelinks-none.json
  unset JIRA_BASE_URL
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  grep -qx 'verdict=none' "$GITHUB_OUTPUT"
  [[ "$output" == *"JIRA_BASE_URL"* ]]
}

@test "no run: refusal, never 0, verdict=none" {
  nightly_run runs-empty.json
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  grep -qx 'verdict=none' "$GITHUB_OUTPUT"
}

@test "red explained by subset: exit 0, verdict=green, the summary names the Taak" {
  red_run_with job-log-a.txt search-one.json property-ab.json remotelinks-none.json
  run "$SCRIPT"
  [ "$status" -eq 0 ]
  grep -qx 'verdict=green' "$GITHUB_OUTPUT"
  grep -q 'NIGHT-1' "$GITHUB_STEP_SUMMARY"
}

@test "gate exit 2 (no verdict): exit 1, verdict=none" {
  fake_gate 2 $'verdict: none\nno verdict'
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  grep -qx 'verdict=none' "$GITHUB_OUTPUT"
}

@test "a gate exit other than 0, 1 and 2 is a refusal with verdict=none" {
  fake_gate 7 $'verdict: none\nsomething odd'
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  grep -qx 'verdict=none' "$GITHUB_OUTPUT"
}

@test "no variable replaces the gate: NIGHTLY_GATE_SCRIPT is ignored" {
  marker="$BATS_TEST_TMPDIR/other-gate-ran"
  other="$BATS_TEST_TMPDIR/other-gate.sh"
  printf '#!/usr/bin/env bash\ntouch "%s"\nexit 0\n' "$marker" >"$other"
  chmod +x "$other"
  export NIGHTLY_GATE_SCRIPT="$other"
  nightly_run runs-empty.json
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  [ ! -e "$marker" ]
  grep -qx 'verdict=none' "$GITHUB_OUTPUT"
}

@test "a red gate never publishes verdict=green" {
  fake_gate 1 $'verdict: red\nreason\nfailed tests:\n  one'
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  grep -qx 'verdict=red' "$GITHUB_OUTPUT"
  absent 'verdict=green' "$GITHUB_OUTPUT"
}

@test "hostile failed test ids and reason lines: exactly the keys verdict and summary, nothing raw in the summary" {
  esc="$(printf '\033')"
  grave="$(printf '\313\213')"
  fake_gate 1 "$(
    printf 'verdict: red\n<script>alert(1)</script> @someone a | b ` tick %s[31m ::set-output name=x::y\n' "$esc"
    printf 'the latest nightly run is red\nEOF\nrun: https://example.test/runs/1\nfailed tests:\n'
    printf '  x <script>alert(1)</script>\n  a | b\n  tick ` tock\n  hi @someone\n  esc%s[31m\n  EOF\n' "$esc"
    printf '  [x](http://evil)\n  ![x](y)\n'
    printf 'to explain it, record them\n'
  )"
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  [ "$(output_keys)" = "$(printf 'verdict\nsummary')" ]
  for f in "$GITHUB_OUTPUT" "$GITHUB_STEP_SUMMARY"; do
    absent '<script>' "$f"
    absent_regex '@[A-Za-z]' "$f"
    absent "$esc" "$f"
  done
  # reason lines, escaped
  grep -qxF '&lt;script&gt;alert(1)&lt;/script&gt; &#64;someone a \| b \` tick [31m ::set-output name=x::y' "$GITHUB_STEP_SUMMARY"
  grep -qxF 'EOF' "$GITHUB_STEP_SUMMARY"
  # ids, each in a code span
  grep -qxF -- '- `x &lt;script&gt;alert(1)&lt;/script&gt;`' "$GITHUB_STEP_SUMMARY"
  grep -qxF -- '- `a \| b`' "$GITHUB_STEP_SUMMARY"
  grep -qxF -- "- \`tick $grave tock\`" "$GITHUB_STEP_SUMMARY"
  grep -qxF -- '- `hi &#64;someone`' "$GITHUB_STEP_SUMMARY"
  grep -qxF -- '- `esc[31m`' "$GITHUB_STEP_SUMMARY"
  grep -qxF -- '- `[x](http://evil)`' "$GITHUB_STEP_SUMMARY"
  grep -qxF -- '- `![x](y)`' "$GITHUB_STEP_SUMMARY"
}

@test "more than 50 failed ids: only 'and N more' stands for the rest" {
  fake_gate 1 "$(
    printf 'verdict: red\nreason\nfailed tests:\n'
    seq 1 60 | sed 's/^/  test-id-/'
  )"
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  grep -qxF -- '- and 10 more' "$GITHUB_STEP_SUMMARY"
  grep -qxF -- '- `test-id-50`' "$GITHUB_STEP_SUMMARY"
  absent 'test-id-51' "$GITHUB_STEP_SUMMARY"
}

@test "a very long id and a very long reason line keep the summary small" {
  long="$(head -c 20000 /dev/zero | tr '\0' 'a')"
  fake_gate 1 "$(printf 'verdict: red\n%s\nfailed tests:\n  %s\n' "$long" "$long")"
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  [ "$(wc -c <"$GITHUB_STEP_SUMMARY")" -lt 2000 ]
  grep -q -- '\.\.\.`$' "$GITHUB_STEP_SUMMARY"
  grep -q -- '^a*\.\.\.$' "$GITHUB_STEP_SUMMARY"
}

@test "the log is framed by stop-commands and closed with the same token" {
  fake_gate 1 $'verdict: red\n::error::injected\n::set-output name=verdict::green\nfailed tests:\n  one'
  run "$SCRIPT"
  [ "$status" -eq 1 ]
  [[ "${lines[0]}" =~ ^::stop-commands::stop_[0-9a-f]{32}$ ]]
  token="${lines[0]#::stop-commands::}"
  last=$((${#lines[@]} - 1))
  [ "${lines[$last]}" = "::${token}::" ]
  # every gate line sits between the opening and the closing line
  for n in '::error::injected' '::set-output name=verdict::green'; do
    found=0
    for i in $(seq 1 $((last - 1))); do
      [ "${lines[$i]}" = "$n" ] && found=1
    done
    [ "$found" -eq 1 ]
  done
}

@test "no token, no run: a failing random source makes exit 1 and verdict=none, the gate is not run" {
  mkdir "$BATS_TEST_TMPDIR/bin"
  printf '#!/usr/bin/env bash\nexit 1\n' >"$BATS_TEST_TMPDIR/bin/od"
  chmod +x "$BATS_TEST_TMPDIR/bin/od"
  nightly_run runs-success.json
  PATH="$BATS_TEST_TMPDIR/bin:$PATH" run "$SCRIPT"
  [ "$status" -eq 1 ]
  grep -qx 'verdict=none' "$GITHUB_OUTPUT"
  absent 'verdict=green' "$GITHUB_OUTPUT"
  [ ! -s "$STUB_LOG" ]
  [[ "$output" != *"stop_"* ]]
}

@test "no token from a malformed random source: exit 1 and verdict=none" {
  mkdir "$BATS_TEST_TMPDIR/bin"
  printf '#!/usr/bin/env bash\necho " zz 1"\n' >"$BATS_TEST_TMPDIR/bin/od"
  chmod +x "$BATS_TEST_TMPDIR/bin/od"
  nightly_run runs-success.json
  PATH="$BATS_TEST_TMPDIR/bin:$PATH" run "$SCRIPT"
  [ "$status" -eq 1 ]
  grep -qx 'verdict=none' "$GITHUB_OUTPUT"
  [ ! -s "$STUB_LOG" ]
}

# --- the workflow ----------------------------------------------------------------------------

@test "workflow: parses, and triggers are exactly workflow_call and workflow_dispatch" {
  [ -f "$WORKFLOW" ]
  [ "$(yq -o=json -I=0 '.on | keys | sort' "$WORKFLOW")" = '["workflow_call","workflow_dispatch"]' ]
}

@test "workflow: every job's permissions are exactly contents: read and actions: read" {
  [ "$(yq '.jobs | length' "$WORKFLOW")" -ge 1 ]
  [ "$(yq -o=json -I=0 '[.jobs[] | (.permissions // {} | to_entries | map(.key + "=" + .value) | sort | join(","))] | unique' "$WORKFLOW")" = '["actions=read,contents=read"]' ]
}

@test "workflow: no write permission anywhere" {
  [ "$(yq '[.. | select(tag == "!!str") | select(. == "write" or . == "write-all")] | length' "$WORKFLOW")" -eq 0 ]
}

@test "workflow: no secrets: inherit, no continue-on-error, no input" {
  run grep -Eq 'secrets:\s*inherit' "$WORKFLOW"
  [ "$status" -eq 1 ]
  [ "$(yq '[.. | select(tag == "!!map") | select(has("continue-on-error"))] | length' "$WORKFLOW")" -eq 0 ]
  [ "$(yq '.on.workflow_call.inputs // "none"' "$WORKFLOW")" = none ]
  [ "$(yq '.on.workflow_dispatch.inputs // "none"' "$WORKFLOW")" = none ]
}

@test "workflow: a step runs scripts/ci/nightly-gate-step.sh" {
  [ "$(yq '[.jobs[].steps[] | select(.run == "scripts/ci/nightly-gate-step.sh")] | length' "$WORKFLOW")" -eq 1 ]
}

@test "workflow: workflow_call outputs verdict and summary" {
  [ "$(yq -o=json -I=0 '.on.workflow_call.outputs | keys | sort' "$WORKFLOW")" = '["summary","verdict"]' ]
}

@test "workflow: every checkout step sets persist-credentials: false" {
  [ "$(yq -o=json -I=0 '[.jobs[].steps[] | select((.uses // "") | test("^actions/checkout@")) | .with."persist-credentials"]' "$WORKFLOW")" = '[false]' ]
}

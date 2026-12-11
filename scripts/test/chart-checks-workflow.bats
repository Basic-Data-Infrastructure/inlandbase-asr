#!/usr/bin/env bats
# .github/workflows/chart-checks.yml: its trigger path lists, its sparse checkout list and
# its tool pins must stay in step with each other, with charts/check-charts.sh (helm, kubectl)
# and with the bats workflow (yq). On a GitHub-hosted runner the job checks out only the sparse
# list, so a path the gates read that the list misses fails in CI; this suite fails first, naming
# the path. On a self-hosted runner the job must check out the whole repository.
#
# Run: nix-shell -p bats yq-go python3 --run 'bats scripts/test/'

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  WORKFLOW="${CHART_CHECKS_WORKFLOW:-$REPO_ROOT/.github/workflows/chart-checks.yml}"
  CHECK_CHARTS="$REPO_ROOT/charts/check-charts.sh"
  BATS_WORKFLOW="$REPO_ROOT/.github/workflows/bats.yml"
}

# The sparse checkout step's sparse-checkout list, one pattern per line, blank lines dropped.
sparse_list() {
  yq '.jobs[].steps[] | select(.uses == "actions/checkout@*" and (.with | has("sparse-checkout"))) | .with.sparse-checkout' "$WORKFLOW" \
    | sed '/^[[:space:]]*$/d'
}

@test "the workflow file exists and parses" {
  [ -f "$WORKFLOW" ]
  yq '.' "$WORKFLOW" >/dev/null
}

@test "push paths equal pull_request paths minus ctn-deploy/**" {
  pr="$(yq '.on.pull_request.paths[]' "$WORKFLOW" | grep -vxF 'ctn-deploy/**' | sort)"
  push="$(yq '.on.push.paths[]' "$WORKFLOW" | sort)"
  echo "pull_request minus ctn-deploy/**:"; echo "$pr"
  echo "push:"; echo "$push"
  [ -n "$pr" ]
  [ "$pr" = "$push" ]
  yq '.on.pull_request.paths[]' "$WORKFLOW" | grep -qxF 'ctn-deploy/**'
}

@test "push runs on main only" {
  [ "$(yq -o=json -I=0 '.on.push.branches' "$WORKFLOW")" = '["main"]' ]
}

@test "the sparse checkout list covers every pull_request path" {
  sparse="$(sparse_list)"
  [ -n "$sparse" ]
  [ "$(yq '.jobs[].steps[] | select(.uses == "actions/checkout@*" and (.with | has("sparse-checkout"))) | .with.sparse-checkout-cone-mode' "$WORKFLOW")" = false ]
  missing=()
  while IFS= read -r p; do
    grep -qxF -- "$p" <<<"$sparse" || missing+=("$p")
  done < <(yq '.on.pull_request.paths[]' "$WORKFLOW")
  for p in "${missing[@]}"; do echo "not in the sparse checkout list: $p"; done
  [ "${#missing[@]}" -eq 0 ]
}

@test "the sparse checkout runs only on a GitHub-hosted runner, and a self-hosted runner gets a full checkout" {
  # A self-hosted runner keeps its workspace: after a non-cone sparse checkout, the next job on
  # that runner checks out a tree without the repository's files.
  checkouts="$(yq -o=json -I=0 '[.jobs[].steps[] | select(.uses == "actions/checkout@*") | {"if": .if, "inputs": ((.with // {}) | keys)}]' "$WORKFLOW")"
  echo "$checkouts"
  [ "$(jq 'length' <<<"$checkouts")" -eq 2 ]
  sparse="$(jq -c '[.[] | select(.inputs | any(startswith("sparse-checkout")))]' <<<"$checkouts")"
  full="$(jq -c '[.[] | select(.inputs | any(startswith("sparse-checkout")) | not)]' <<<"$checkouts")"
  [ "$(jq -r 'length' <<<"$sparse")" -eq 1 ]
  [ "$(jq -r '.[0].if' <<<"$sparse")" = "runner.environment == 'github-hosted'" ]
  [ "$(jq -r 'length' <<<"$full")" -eq 1 ]
  [ "$(jq -r '.[0].if' <<<"$full")" = "runner.environment != 'github-hosted'" ]
  [ "$(jq -c '.[0].inputs' <<<"$full")" = '[]' ]
}

@test "no push path admits ctn-deploy/ or ctn-deploy-prod/" {
  dir="$BATS_TEST_TMPDIR/workflows"
  mkdir -p "$dir"
  cp "$WORKFLOW" "$dir/chart-checks.yml"
  run "$REPO_ROOT/scripts/check-deploy-dirs-trigger-nothing.sh" "$dir"
  echo "$output"
  [ "$status" -eq 0 ]
}

@test "read-only token, no secrets, no pull_request_target, a fork PR never reaches the self-hosted runner" {
  [ "$(yq '.on | has("pull_request_target")' "$WORKFLOW")" = false ]
  [ "$(yq -o=json -I=0 '.permissions' "$WORKFLOW")" = '{"contents":"read"}' ]
  run grep -n 'secrets\.' "$WORKFLOW"
  [ "$status" -eq 1 ]
  fork_safe="\${{ vars.RUNNER != '' && (github.event_name != 'pull_request' || !github.event.pull_request.head.repo.fork) && fromJSON(vars.RUNNER) || 'ubuntu-latest' }}"
  [ "$(yq '[.jobs[].runs-on] | unique | .[]' "$WORKFLOW")" = "$fork_safe" ]
}

@test "each of the five gates has its own step, which runs after an earlier red gate but not after a failed setup step" {
  for gate in charts/check-charts.sh charts/bdi-asr/parity-all.sh charts/bdi-keycloak/parity-all.sh \
    infrastructure/azure-cluster/envs/check-envs.sh infrastructure/azure-cluster/ingress-nginx-internal/test-render.sh; do
    n="$(GATE="$gate" yq '[.jobs[].steps[] | select(.run // "" | contains(strenv(GATE)))] | length' "$WORKFLOW")"
    echo "$gate: $n step(s)"
    [ "$n" -eq 1 ]
    cond="$(GATE="$gate" yq '.jobs[].steps[] | select(.run // "" | contains(strenv(GATE))) | .if' "$WORKFLOW")"
    echo "$gate: if: $cond"
    [ "$cond" = "(success() || failure()) && steps.base.outcome == 'success' && steps.tools.outcome == 'success'" ]
  done
  [ "$(yq '.jobs[].steps[] | select(.name == "Fetch the base commit") | .id' "$WORKFLOW")" = base ]
  [ "$(yq '.jobs[].steps[] | select(.name == "Install pinned helm, kubectl and yq") | .id' "$WORKFLOW")" = tools ]
}

@test "concurrency: a pull request has one group per ref and cancels in progress, a push has one group per commit" {
  group="$(yq '.concurrency.group' "$WORKFLOW")"
  cancel="$(yq '.concurrency.cancel-in-progress' "$WORKFLOW")"
  echo "group: $group"; echo "cancel-in-progress: $cancel"
  [ "$group" = "\${{ github.workflow }}-\${{ github.event_name == 'pull_request' && github.ref || github.sha }}" ]
  [ "$cancel" = "\${{ github.event_name == 'pull_request' }}" ]
}

@test "concurrency: a push to main never shares a group with another push" {
  # GitHub keeps one pending run per group, so a group keyed on the ref alone would cancel the
  # pending run of a middle merge when three merges land in quick succession.
  group="$(yq '.concurrency.group' "$WORKFLOW")"
  echo "group: $group"
  [[ "$group" == *"github.sha"* ]]
  [ "$group" != "\${{ github.workflow }}-\${{ github.ref }}" ]
  # github.ref is used only when the event is a pull request.
  stripped="${group//"github.event_name == 'pull_request' && github.ref"/}"
  [[ "$stripped" != *"github.ref"* ]]
}

@test "helm and kubectl are pinned to the versions check-charts.sh names, each with a sha256" {
  for tool in HELM KUBECTL; do
    want="$(sed -n "s/^${tool}_IMAGE=.*# v\{0,1\}\([0-9][0-9.]*\)\$/\1/p" "$CHECK_CHARTS")"
    got="$(yq ".env.${tool}_VERSION" "$WORKFLOW")"
    sum="$(yq ".env.${tool}_SHA256" "$WORKFLOW")"
    echo "$tool: check-charts.sh $want, workflow $got, sha256 $sum"
    [ -n "$want" ]
    [ "${got#v}" = "$want" ]
    [[ "$sum" =~ ^[0-9a-f]{64}$ ]]
  done
}

@test "parity.sh and test-render-lib.sh default to the image digests check-charts.sh pins" {
  for tool in HELM KUBECTL YQ; do
    # The pin is either TOOL_IMAGE=<ref> or, where the self-test's recorded red overrides it,
    # TOOL_IMAGE=${TOOL_IMAGE:-<ref>}; both carry the same digest.
    want="$(sed -n -E "s/^${tool}_IMAGE=(\\\$\\{${tool}_IMAGE:-)?([^ }]*@sha256:[0-9a-f]{64})\\}? .*\$/\\2/p" "$CHECK_CHARTS")"
    echo "$tool: check-charts.sh $want"
    [ -n "$want" ]
    for script in parity.sh test-render-lib.sh; do
      got="$(sed -n "s/.*\\\${${tool}_IMAGE:-\\([^}]*\\)}.*/\\1/p" "$REPO_ROOT/charts/$script")"
      echo "  $script: $got"
      [ "$got" = "$want" ]
    done
  done
}

@test "yq is pinned to the version and sha256 the bats workflow pins" {
  for key in YQ_VERSION YQ_SHA256; do
    want="$(yq ".env.${key}" "$BATS_WORKFLOW")"
    got="$(yq ".env.${key}" "$WORKFLOW")"
    echo "$key: bats.yml $want, chart-checks.yml $got"
    [ -n "$want" ]
    [ "$want" != null ]
    [ "$got" = "$want" ]
  done
  [[ "$(yq '.env.YQ_SHA256' "$WORKFLOW")" =~ ^[0-9a-f]{64}$ ]]
}

@test "kubectl is pinned to the version and sha256 the bats workflow pins" {
  for key in KUBECTL_VERSION KUBECTL_SHA256; do
    want="$(yq ".env.${key}" "$BATS_WORKFLOW")"
    got="$(yq ".env.${key}" "$WORKFLOW")"
    echo "$key: bats.yml $want, chart-checks.yml $got"
    [ -n "$want" ]
    [ "$want" != null ]
    [ "$got" = "$want" ]
  done
  [[ "$(yq '.env.KUBECTL_SHA256' "$BATS_WORKFLOW")" =~ ^[0-9a-f]{64}$ ]]
}

@test "keycloak-readonly-start.yml pins helm and yq to the versions and sha256 chart-checks.yml pins" {
  start="${KEYCLOAK_READONLY_START_WORKFLOW:-$REPO_ROOT/.github/workflows/keycloak-readonly-start.yml}"
  for key in HELM_VERSION HELM_SHA256 YQ_VERSION YQ_SHA256; do
    want="$(yq ".env.${key}" "$WORKFLOW")"
    got="$(yq ".env.${key}" "$start")"
    echo "$key: chart-checks.yml $want, keycloak-readonly-start.yml $got"
    [ -n "$want" ]
    [ "$want" != null ]
    [ "$got" = "$want" ]
  done
}

@test "the readonly-start pin comparison turns red when any one of the four pins differs" {
  start="$REPO_ROOT/.github/workflows/keycloak-readonly-start.yml"
  for key in HELM_VERSION HELM_SHA256 YQ_VERSION YQ_SHA256; do
    scratch="$BATS_TEST_TMPDIR/$key.yml"
    cp "$start" "$scratch"
    KEY="$key" yq -i '.env[strenv(KEY)] = "mutated"' "$scratch"
    run env KEYCLOAK_READONLY_START_WORKFLOW="$scratch" bats --filter 'keycloak-readonly-start.yml pins helm and yq' "$BATS_TEST_FILENAME"
    echo "$key mutated: status $status"
    [ "$status" -ne 0 ]
  done
}

@test "test-readonly-start.sh runs the database image by digest" {
  script="${READONLY_START_SCRIPT:-$REPO_ROOT/charts/bdi-keycloak/test-readonly-start.sh}"
  line="$(grep -E '^ *postgres:[0-9]' "$script" | tr '\n' ' ')"
  echo "$line"
  [[ "$line" =~ ^[[:space:]]*postgres:[0-9][0-9.]*@sha256:[0-9a-f]{64}[[:space:]] ]]
}

@test "the database image digest check turns red for a bare postgres tag" {
  scratch="$BATS_TEST_TMPDIR/test-readonly-start.sh"
  sed -E 's/(postgres:[0-9.]+)@sha256:[0-9a-f]{64}/\1/' "$REPO_ROOT/charts/bdi-keycloak/test-readonly-start.sh" >"$scratch"
  run env READONLY_START_SCRIPT="$scratch" bats --filter 'runs the database image by digest' "$BATS_TEST_FILENAME"
  [ "$status" -ne 0 ]
}

# A docker that answers every call with exit 0 and no output: reachable for `docker info`, and a
# yq that reads nothing. The fixtures must then report a failed tool, never a pass.
silent_docker() {
  mkdir -p "$BATS_TEST_TMPDIR/silent-bin"
  printf '#!/bin/bash\nexit 0\n' >"$BATS_TEST_TMPDIR/silent-bin/docker"
  chmod +x "$BATS_TEST_TMPDIR/silent-bin/docker"
  export PATH="$BATS_TEST_TMPDIR/silent-bin:$PATH"
}

@test "check-charts.sh fails bdi-asr/dev--env when yq reads nothing, and names an overriding yq image" {
  silent_docker
  YQ_IMAGE=silent:img run "$CHECK_CHARTS"
  echo "$output"
  [ "$status" -ne 0 ]
  [[ "$output" == *"NOTE  yq image overridden from the environment: silent:img"* ]]
  grep -q '^FAIL  self-test bdi-asr/dev--env: a rule.s tool failed' <<<"$output"
  ! grep -q '^PASS  self-test bdi-asr/dev--env' <<<"$output"
}

@test "check-charts.sh prints no yq override line when YQ_IMAGE is not set" {
  silent_docker
  unset YQ_IMAGE
  run "$CHECK_CHARTS"
  echo "$output"
  # A run that printed nothing would pass the absence check alone, so a line every run prints
  # proves the output was captured.
  grep -q '^PASS  check-schemas: every sum in SHA256SUMS matches' <<<"$output"
  [[ "$output" != *"yq image overridden"* ]]
}

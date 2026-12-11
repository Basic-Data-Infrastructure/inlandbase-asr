#!/usr/bin/env bats
# release.sh master-users: the keycloak-master-users Job as an explicit operator step, not an
# Argo CD sync hook. az, kubectl, scutil and helm are stubbed (stubs/); charts/render-argo-app.sh
# and yq run for real, against the stub helm's fixed manifest, so what is checked is the step's
# own behaviour: which command it prints, what it feeds `kubectl create`, and what it does with the
# Job's outcome. Every stub call lands in STUB_LOG; the manifest `kubectl create -f -` reads is kept
# in STUB_CREATE_CAPTURE. Needs yq (mikefarah v4) on PATH.
#
# MASTER_USERS_COMPARE_REF=HEAD points the "checkout equals main" refusal at this checkout, so the
# non-dry-run cases run on a feature branch and on a shallow CI checkout alike.
#
# Run: nix-shell -p bats yq-go --run 'bats scripts/test/'

setup() {
  # The suite is hermetic by itself, whatever the caller's environment. No rc file of the caller's
  # may run in release.sh or a helper's bash: BASH_ENV is read by every non-interactive bash, and
  # one that puts a real kubectl first on PATH would bypass every stub. An exported shell function
  # outranks PATH, so none may shadow a stubbed tool. HOME is an empty directory and KUBECONFIG names
  # a file that does not exist, so even a real kubectl that slipped through reaches no cluster.
  unset BASH_ENV ENV
  unset -f kubectl helm az curl scutil
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  export HOME="$BATS_TEST_TMPDIR/home"
  mkdir -p "$HOME"
  export KUBECONFIG="$BATS_TEST_TMPDIR/no-such-kubeconfig"
  export STUB_LOG="$BATS_TEST_TMPDIR/stub.log"
  export STUB_CREATE_CAPTURE="$BATS_TEST_TMPDIR/created.yaml"
  : >"$STUB_LOG"
  export PATH="$BATS_TEST_DIRNAME/stubs:$PATH"
  local tool
  for tool in kubectl helm az curl scutil; do
    if [[ "$(type -t "$tool")" != file || "$(command -v "$tool")" != "$BATS_TEST_DIRNAME/stubs/$tool" ]]; then
      echo "NOT HERMETIC: $tool resolves to $(type "$tool" 2>&1 | head -1), not the stub $BATS_TEST_DIRNAME/stubs/$tool" >&2
      return 1
    fi
  done
  export MASTER_USERS_COMPARE_REF=HEAD
  export MASTER_USERS_POLL_SECONDS=0
}

# A real kubectl run through kuberlr leaves a .kuberlr directory in its working directory.
teardown() {
  if [[ -e "$REPO_ROOT/.kuberlr" ]]; then
    echo "NOT HERMETIC: $REPO_ROOT/.kuberlr exists, so a real kubectl ran (or one ran before the suite): delete it" >&2
    return 1
  fi
}

# The name the step gave its Job, from its "Creating Job <name> in <namespace>" line.
job_name() {
  sed -n 's/^==> Creating Job \(keycloak-master-users-[^ ]*\) in .*/\1/p' <<<"$output"
}

@test "dev --dry-run prints the render command and creates nothing" {
  run "$REPO_ROOT/release.sh" --env dev master-users --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"DRY-RUN: would render: charts/render-argo-app.sh infrastructure/azure-cluster/apps/keycloak-dev.yaml -f charts/bdi-keycloak/master-users-run.yaml"* ]]
  [[ "$output" == *"DRY-RUN: would create Job keycloak-master-users-"*" in keycloak-dev"* ]]
  ! grep -q -- ' create ' "$STUB_LOG" || { echo "$STUB_LOG holds ' create '"; false; }
  ! grep -q -- '^helm ' "$STUB_LOG" || { echo "$STUB_LOG holds '^helm '"; false; }
  [ ! -e "$STUB_CREATE_CAPTURE" ]
}

@test "preview is refused before any kubectl call, naming masterUsers.enabled" {
  run "$REPO_ROOT/release.sh" master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"masterUsers.enabled"* ]]
  [[ "$output" == *"preview"* ]]
  ! grep -q -- '^kubectl ' "$STUB_LOG" || { echo "$STUB_LOG holds '^kubectl '"; false; }
  [ ! -s "$STUB_LOG" ]
}

@test "an unknown master-users option is refused" {
  run "$REPO_ROOT/release.sh" --env dev master-users --force
  [ "$status" -eq 2 ]
  [[ "$output" == *"Unknown master-users option: --force"* ]]
  [ ! -s "$STUB_LOG" ]
}

@test "two runs create two different Job names" {
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 0 ]
  first="$(job_name)"
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 0 ]
  second="$(job_name)"
  echo "first=$first second=$second"
  [[ "$first" =~ ^keycloak-master-users-[0-9]{14}-[0-9]+$ ]]
  [[ "$second" =~ ^keycloak-master-users-[0-9]{14}-[0-9]+$ ]]
  [ "$first" != "$second" ]
}

@test "the manifest given to kubectl create is exactly one Job: renamed, no Argo CD annotation, no ExternalSecret" {
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 0 ]
  name="$(job_name)"
  [ -n "$name" ]
  grep -q "create -f -" "$STUB_LOG"
  [ "$(yq -N 'select(. != null) | .kind' "$STUB_CREATE_CAPTURE" | wc -l | tr -d ' ')" -eq 1 ]
  [ "$(yq -N '.kind' "$STUB_CREATE_CAPTURE")" = Job ]
  [ "$(yq -N '.metadata.name' "$STUB_CREATE_CAPTURE")" = "$name" ]
  ! grep -q -- 'argocd.argoproj.io' "$STUB_CREATE_CAPTURE" || { echo "$STUB_CREATE_CAPTURE holds 'argocd.argoproj.io'"; false; }
  ! grep -q -- 'ExternalSecret' "$STUB_CREATE_CAPTURE" || { echo "$STUB_CREATE_CAPTURE holds 'ExternalSecret'"; false; }
  # The render it came from is the environment's Application with the run file.
  grep -q '^helm template keycloak ' "$STUB_LOG"
  grep -q -- '--namespace keycloak-dev' "$STUB_LOG"
  grep -q -- '-f charts/bdi-keycloak/master-users-run.yaml' "$STUB_LOG"
}

@test "a Complete Job has its log printed and is deleted" {
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 0 ]
  name="$(job_name)"
  [[ "$output" == *'"added" : 0'* ]]
  [[ "$output" == *'"skipped" : 3'* ]]
  grep -q "delete job $name" "$STUB_LOG"
}

@test "a Failed Job exits non-zero, prints its log and is kept" {
  export STUB_JOB_STATUS=Failed
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -ne 0 ]
  [[ "$output" == *"FAILED"* ]]
  [[ "$output" == *"kept"* ]]
  grep -q ' logs job/keycloak-master-users-' "$STUB_LOG"
  ! grep -q -- 'delete job' "$STUB_LOG" || { echo "$STUB_LOG holds 'delete job'"; false; }
}

@test "a Job that never finishes exits non-zero and is kept" {
  export STUB_JOB_STATUS=Running
  export MASTER_USERS_WAIT_SECONDS=0
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -ne 0 ]
  [[ "$output" == *"did not finish"* ]]
  ! grep -q -- 'delete job' "$STUB_LOG" || { echo "$STUB_LOG holds 'delete job'"; false; }
}

@test "a render with no Job is refused before kubectl create" {
  export STUB_HELM_NO_JOB=true
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"masterUsers.runJob did not take effect"* ]]
  ! grep -q -- ' create ' "$STUB_LOG" || { echo "$STUB_LOG holds ' create '"; false; }
}

@test "a rendered Job with an Argo CD annotation is refused before kubectl create" {
  export STUB_HELM_JOB_HOOK=true
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"argocd.argoproj.io"* ]]
  ! grep -q -- ' create ' "$STUB_LOG" || { echo "$STUB_LOG holds ' create '"; false; }
}

@test "a comparison ref this clone does not have is refused before kubectl create" {
  export MASTER_USERS_COMPARE_REF=no-such-ref-for-the-test
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"master-users is refused"* ]]
  ! grep -q -- ' create ' "$STUB_LOG" || { echo "$STUB_LOG holds ' create '"; false; }
  ! grep -q -- '^helm ' "$STUB_LOG" || { echo "$STUB_LOG holds '^helm '"; false; }
}

@test "the Secret the Job mounts must exist" {
  # kubectl stub answers every get with success; a missing Secret is a failing get.
  stub_dir="$BATS_TEST_TMPDIR/bin"
  mkdir -p "$stub_dir"
  cat >"$stub_dir/kubectl" <<'SH'
#!/usr/bin/env bash
echo "kubectl $*" >>"$STUB_LOG"
[[ "$*" == *" get secret keycloak-master-users"* ]] && exit 1
exit 0
SH
  chmod +x "$stub_dir/kubectl"
  PATH="$stub_dir:$PATH" run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"secret keycloak-master-users is not in keycloak-dev"* ]]
  ! grep -q -- ' create ' "$STUB_LOG" || { echo "$STUB_LOG holds ' create '"; false; }
}

@test "reset --dry-run on dev announces the master-users step" {
  run "$REPO_ROOT/release.sh" --env dev reset --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"Running the master-users step"* ]]
  [[ "$output" == *"DRY-RUN: would render: charts/render-argo-app.sh infrastructure/azure-cluster/apps/keycloak-dev.yaml -f charts/bdi-keycloak/master-users-run.yaml"* ]]
}

@test "reset --db-only --dry-run on dev does not announce it" {
  run "$REPO_ROOT/release.sh" --env dev reset --db-only --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" != *"master-users step"* ]]
  [[ "$output" != *"render-argo-app.sh"* ]]
}

@test "reset --dry-run on preview does not announce it" {
  run "$REPO_ROOT/release.sh" reset --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" != *"master-users step"* ]]
  [[ "$output" != *"render-argo-app.sh"* ]]
}

@test "reset on dev is refused before it destroys anything when master-users would be refused" {
  MASTER_USERS_COMPARE_REF=refs/heads/no-such-ref run "$REPO_ROOT/release.sh" --env dev reset --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"reset is refused before it destroys anything"* ]]
  [[ "$output" == *"no-such-ref does not exist"* ]]
  ! grep -q -- ' run ' "$STUB_LOG" || { echo "$STUB_LOG holds ' run '"; false; }
  ! grep -q -- 'rollout restart' "$STUB_LOG" || { echo "$STUB_LOG holds 'rollout restart'"; false; }
}

@test "reset --dry-run on dev reports the refusal without exiting" {
  MASTER_USERS_COMPARE_REF=refs/heads/no-such-ref run "$REPO_ROOT/release.sh" --env dev reset --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"a real reset would be refused before it destroys anything"* ]]
}

@test "reset --db-only on dev is not refused for master-users, which it does not run" {
  MASTER_USERS_COMPARE_REF=refs/heads/no-such-ref run "$REPO_ROOT/release.sh" --env dev reset --db-only --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" != *"refused"* ]]
}

@test "an untracked template under charts/bdi-keycloak is a source refusal" {
  stray="$REPO_ROOT/charts/bdi-keycloak/templates/zz-untracked-bats.yaml"
  : >"$stray"
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  rm -f "$stray"
  [ "$status" -eq 1 ]
  [[ "$output" == *"untracked files in charts/bdi-keycloak"* ]]
  ! grep -q -- ' create ' "$STUB_LOG" || { echo "$STUB_LOG holds ' create '"; false; }
}

# master_users_enabled with no yq on PATH: preview's values never name masterUsers, so the step
# cannot be enabled there and needs no yq; dev's values do, so a missing yq must still stop it.
#
# The shell must read no startup file. Under `env -i` HOME is unset, but bash still finds the
# operator's ~/.bashrc through the password database, and it reads that file for `bash -c` when its
# stdin is a socket (bash's remote-shell rule; an agent's tool shell has one). That rc file can put
# a real kubectl on PATH and run it (`kubectl completion bash`), which asks the current kube
# context's API server for its version and may download a kubectl into ./.kuberlr. So: --norc
# --noprofile, stdin from /dev/null, and HOME an empty directory the case checks stays empty.
enabled_without_yq() { # env
  local home="$BATS_TEST_TMPDIR/home" marker="$BATS_TEST_TMPDIR/marker"
  mkdir -p "$BATS_TEST_TMPDIR/empty-path" "$home"
  : >"$marker"
  run env -i PATH="$BATS_TEST_TMPDIR/empty-path" HOME="$home" KC_VERSION=x KC_REVISION=x \
    "$BASH" --norc --noprofile -c \
    'cd "$1" && . ./preview-lib.sh && if master_users_enabled "$2"; then echo enabled; else echo "not enabled"; fi' \
    _ "$REPO_ROOT" "$1" </dev/null
  # Nothing ran that writes a home directory or a kuberlr cache.
  [ -z "$(ls -A "$home")" ] || { echo "the case wrote to its HOME: $(ls -A "$home")"; false; }
  [ -z "$(find "$REPO_ROOT" -maxdepth 1 -name .kuberlr -newer "$marker")" ] \
    || { echo "the case ran a real kubectl: $REPO_ROOT/.kuberlr was written"; false; }
}

@test "with no yq on PATH, preview reads as not enabled and needs no yq" {
  enabled_without_yq preview
  [ "$status" -eq 0 ]
  [ "$output" = "not enabled" ]
}

@test "with no yq on PATH, dev still stops on the missing yq instead of reading as not enabled" {
  enabled_without_yq dev
  [ "$status" -eq 1 ]
  [[ "$output" == *"yq is not on PATH"* ]]
  [[ "$output" != *"not enabled"* ]]
}

# refute_logged <text>: the stub log holds no call containing <text>. A bare `! grep` that is not a
# test's last command asserts nothing in bats (set -e ignores a negated command), so every negative
# grep in this file either goes through this or ends in `|| { echo ...; false; }`.
refute_logged() {
  if grep -q -- "$1" "$STUB_LOG"; then
    echo "unexpected stub call containing '$1':" >&2
    grep -- "$1" "$STUB_LOG" >&2
    return 1
  fi
}

# --- The Job's image must be the one deployment/keycloak runs -------------------------------------

@test "a Job on the image deployment/keycloak runs is created, after the image was read" {
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 0 ]
  read_at="$(grep -n ' get deployment keycloak ' "$STUB_LOG" | head -1 | cut -d: -f1)"
  create_at="$(grep -n ' create -f -' "$STUB_LOG" | head -1 | cut -d: -f1)"
  [ -n "$read_at" ]
  [ -n "$create_at" ]
  [ "$read_at" -lt "$create_at" ]
  [[ "$output" == *"✓ master users of dev: added 0 / skipped 3"* ]]
}

@test "a Job whose image differs from deployment/keycloak's is refused before kubectl create, naming both" {
  export STUB_KC_DEPLOY_IMAGE=example.invalid/keycloak@sha256:0000000000000000000000000000000000000000000000000000000000000000
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"master-users is refused"* ]]
  [[ "$output" == *"the Job would run example.invalid/keycloak,"* ]]
  [[ "$output" == *"runs $STUB_KC_DEPLOY_IMAGE"* ]]
  [[ "$output" == *"Wait until argocd/keycloak-dev has synced"* ]]
  refute_logged ' create '
}

@test "a deployment/keycloak that cannot be read refuses the Job before kubectl create" {
  export STUB_KC_DEPLOY_ABSENT=true
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"the image of deployment/keycloak in keycloak-dev could not be read"* ]]
  refute_logged ' create '
}

# --- A yq that cannot answer is "cannot tell", never "not enabled" ---------------------------------

# fake_yq <fail|empty>: a yq ahead of the real one that exits 1, or exits 0 printing nothing.
fake_yq() {
  mkdir -p "$BATS_TEST_TMPDIR/yq-bin"
  case "$1" in
    fail) printf '#!/usr/bin/env bash\necho "Error: fake yq failure" >&2\nexit 1\n' ;;
    empty) printf '#!/usr/bin/env bash\nexit 0\n' ;;
  esac >"$BATS_TEST_TMPDIR/yq-bin/yq"
  chmod +x "$BATS_TEST_TMPDIR/yq-bin/yq"
  export PATH="$BATS_TEST_TMPDIR/yq-bin:$PATH"
}

@test "master-users on dev stops when yq fails, before any cluster call" {
  fake_yq fail
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"yq failed to read masterUsers.enabled"* ]]
  [[ "$output" != *"does not set masterUsers.enabled"* ]]
  [ ! -s "$STUB_LOG" ]
}

@test "master-users on dev stops when yq prints nothing, before any cluster call" {
  fake_yq empty
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"as '', not true or false"* ]]
  [[ "$output" != *"does not set masterUsers.enabled"* ]]
  [ ! -s "$STUB_LOG" ]
}

@test "reset on dev stops when yq fails, before it destroys anything" {
  fake_yq fail
  run "$REPO_ROOT/release.sh" --env dev reset --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"yq failed to read masterUsers.enabled"* ]]
  [[ "$output" != *"About to DESTROY"* ]]
  refute_logged ' run '
  refute_logged 'rollout restart'
  refute_logged ' delete '
}

@test "reset on dev stops when yq prints nothing, before it destroys anything" {
  fake_yq empty
  run "$REPO_ROOT/release.sh" --env dev reset --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"as '', not true or false"* ]]
  [[ "$output" != *"About to DESTROY"* ]]
  refute_logged ' run '
  refute_logged 'rollout restart'
  refute_logged ' delete '
}

# --- reset's master-users step and its summary ----------------------------------------------------

# A full reset cannot run through these stubs (its admin mint and realm calls need a live Keycloak),
# so this drives reset's own step and summary functions, as release.sh calls them, and runs a
# stand-in for the reset steps that follow the step.
# run_lib <script> [args...]: runs <script> in a bash that reads no startup file (--norc
# --noprofile, BASH_ENV unset by setup), with stdin from /dev/null (bash reads ~/.bashrc for `bash
# -c` on a socket stdin) and HOME an empty directory; $1 in the script is the repository root. The
# stubs stay first on PATH.
run_lib() {
  local home="$BATS_TEST_TMPDIR/lib-home"
  mkdir -p "$home"
  run env HOME="$home" "$BASH" --norc --noprofile -c "$1" _ "$REPO_ROOT" "${@:2}" </dev/null
}

reset_step_and_summary() {
  run_lib 'cd "$1" && . ./preview-lib.sh && preview_select_env dev && DRY_RUN=false &&
    master_users_reset_step && echo "a later reset step ran" &&
    if master_users_summary; then echo "summary status 0"; else echo "summary status 1"; fi'
}

@test "reset's master-users step reports its counts in the summary, which succeeds" {
  reset_step_and_summary
  [ "$status" -eq 0 ]
  [[ "$output" == *"a later reset step ran"* ]]
  [[ "$output" == *"  master-users: added 0 / skipped 3"* ]]
  [[ "$output" == *"summary status 0"* ]]
}

@test "a failed master-users step in reset: later steps run, the summary says FAILED with the re-run command and fails" {
  export STUB_JOB_STATUS=Failed
  reset_step_and_summary
  [ "$status" -eq 0 ]
  [[ "$output" == *"a later reset step ran"* ]]
  [[ "$output" == *"  master-users: FAILED"*"Re-run: ./release.sh --env dev master-users"* ]]
  [[ "$output" == *"summary status 1"* ]]
}

@test "inside reset, a Job whose image differs from deployment/keycloak's is refused before kubectl create" {
  export STUB_KC_DEPLOY_IMAGE=example.invalid/keycloak@sha256:0000000000000000000000000000000000000000000000000000000000000000
  reset_step_and_summary
  [ "$status" -eq 0 ]
  [[ "$output" == *"the Job would run example.invalid/keycloak,"* ]]
  [[ "$output" == *"  master-users: FAILED"* ]]
  [[ "$output" == *"summary status 1"* ]]
  refute_logged ' create '
}

# report_outcome <env> <seed true|false> <PREVIEW_FAIL 0|1>: reset's step as reset runs it (its
# outcome set by the stubbed Job, see STUB_JOB_STATUS), then preview_report_outcome, the tail
# release.sh ends every run with; prints "outcome status N". The tail runs under release.sh's own
# `set -euo pipefail` in a subshell that no `||` shields, so a failing master_users_summary that
# is not caught ends it early and the report misses its headline.
report_outcome() {
  run_lib 'cd "$1" && . ./preview-lib.sh && preview_select_env "$2" && DRY_RUN=false &&
    RESET=true && SEED=$3 && VERIFY_ONLY=false && PREVIEW_FAIL=$4 && ENV_LABEL="${2^^}" &&
    master_users_reset_step && echo "later reset steps ran" &&
    { ( set -euo pipefail; preview_report_outcome ); echo "outcome status $?"; }' "$@"
}

@test "reset tail, seeded, step ok: master-users line, then reset complete, status 0" {
  report_outcome dev true 0
  [ "$status" -eq 0 ]
  [ "$(grep -c '^  master-users: ' <<<"$output")" -eq 1 ]
  [[ "$output" == *"  master-users: added 0 / skipped 3"*"DEV reset complete — re-initialized and seeded"* ]]
  [[ "$output" == *"outcome status 0"* ]]
}

@test "reset tail, seeded, step failed: no 'reset complete', FAILED with what completed, status 1" {
  export STUB_JOB_STATUS=Failed
  report_outcome dev true 0
  [ "$status" -eq 0 ]
  [ "$(grep -c '^  master-users: ' <<<"$output")" -eq 1 ]
  [[ "$output" == *"later reset steps ran"* ]]
  [[ "$output" == *"  master-users: FAILED"*"Re-run: ./release.sh --env dev master-users"*"DEV reset FAILED in its master-users step — everything else completed: re-initialized and seeded"* ]]
  [[ "$output" != *"reset complete"* ]]
  [[ "$output" == *"outcome status 1"* ]]
}

@test "reset tail, no seed, step ok: reset complete, the Next line, status 0" {
  report_outcome dev false 0
  [ "$status" -eq 0 ]
  [ "$(grep -c '^  master-users: ' <<<"$output")" -eq 1 ]
  [[ "$output" == *"  master-users: added 0 / skipped 3"*"DEV reset complete — the environment is empty"*"Next: dev has NO participants"* ]]
  [[ "$output" == *"outcome status 0"* ]]
}

@test "reset tail, no seed, step failed: FAILED, the Next line, status 1" {
  export STUB_JOB_STATUS=Failed
  report_outcome dev false 0
  [ "$status" -eq 0 ]
  [[ "$output" == *"DEV reset FAILED in its master-users step — everything else completed: the environment is empty"*"Next: dev has NO participants"* ]]
  [[ "$output" != *"reset complete"* ]]
  [[ "$output" == *"outcome status 1"* ]]
}

@test "reset tail on acc, step failed: FAILED, status 1" {
  export STUB_JOB_STATUS=Failed
  report_outcome acc false 0
  [ "$status" -eq 0 ]
  [[ "$output" == *"ACC reset FAILED in its master-users step — everything else completed: re-initialized with the real CTN members only"* ]]
  [[ "$output" != *"reset complete"* ]]
  [[ "$output" == *"outcome status 1"* ]]
}

@test "reset tail, verification failed: the master-users line is still reported, status 1" {
  export STUB_JOB_STATUS=Failed
  report_outcome dev true 1
  [ "$status" -eq 0 ]
  [ "$(grep -c '^  master-users: ' <<<"$output")" -eq 1 ]
  [[ "$output" == *"  master-users: FAILED"*"DEV verification FAILED"* ]]
  [[ "$output" != *"reset complete"* ]]
  [[ "$output" == *"outcome status 1"* ]]
}

# --- The counts in the summary come from the Job's real log shape ---------------------------------

@test "the counts are read from a log that ends with the temporary admin's removal line" {
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 0 ]
  [[ "$output" == *"removed temporary admin master-users-tmp-admin-"* ]]
  [[ "$output" == *"✓ master users of dev: added 0 / skipped 3 "* ]]
}

@test "a completed Job whose log holds no counts says so instead of inventing them" {
  export STUB_JOB_LOG_NO_COUNTS=true
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 0 ]
  [[ "$output" == *"✓ master users of dev: no counts in its log "* ]]
  reset_step_and_summary
  [ "$status" -eq 0 ]
  [[ "$output" == *"  master-users: no counts in its log"* ]]
  [[ "$output" == *"summary status 0"* ]]
}

# --- The rollout of deployment/keycloak must be finished ------------------------------------------

@test "a finished rollout (generation observed, every replica updated and available) lets the Job be created" {
  export STUB_KC_DEPLOY_GENERATION=7 STUB_KC_DEPLOY_OBSERVED=7 STUB_KC_DEPLOY_REPLICAS=1 STUB_KC_DEPLOY_UPDATED=1 STUB_KC_DEPLOY_AVAILABLE=1
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 0 ]
  grep -q ' create -f -' "$STUB_LOG"
}

@test "a generation not yet observed refuses the Job before kubectl create" {
  export STUB_KC_DEPLOY_GENERATION=8 STUB_KC_DEPLOY_OBSERVED=7
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"the rollout of deployment/keycloak in keycloak-dev is still in progress"* ]]
  [[ "$output" == *"again when the rollout is done"* ]]
  refute_logged ' create '
}

@test "a replica not yet available (Recreate: the new pod still migrating) refuses the Job before kubectl create" {
  export STUB_KC_DEPLOY_AVAILABLE=""
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"still in progress"*"available 0"* ]]
  refute_logged ' create '
}

@test "a Job whose initContainer runs another image is refused before kubectl create" {
  export STUB_HELM_JOB_INIT_IMAGE=example.invalid/other-tool
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"the Job would run example.invalid/keycloak and example.invalid/other-tool, but deployment/keycloak"* ]]
  refute_logged ' create '
}

@test "dry run says the image and rollout check runs at execution time" {
  run "$REPO_ROOT/release.sh" --env dev master-users --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"checked against the cluster at execution time"* ]]
  refute_logged 'get deployment keycloak'
}

# --- reset checks the image and the rollout before it destroys anything --------------------------

@test "reset on dev with an image skew is refused before it destroys anything" {
  export STUB_KC_DEPLOY_IMAGE=example.invalid/keycloak@sha256:0000000000000000000000000000000000000000000000000000000000000000
  run "$REPO_ROOT/release.sh" --env dev reset --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"reset is refused before it destroys anything"*"the Job would run example.invalid/keycloak,"* ]]
  [[ "$output" != *"About to DESTROY"* ]]
  refute_logged ' run '
  refute_logged 'rollout restart'
  refute_logged ' delete '
  refute_logged ' create '
}

@test "reset on dev during an unfinished rollout is refused before it destroys anything" {
  export STUB_KC_DEPLOY_GENERATION=8 STUB_KC_DEPLOY_OBSERVED=7
  run "$REPO_ROOT/release.sh" --env dev reset --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"reset is refused before it destroys anything"*"still in progress"* ]]
  [[ "$output" != *"About to DESTROY"* ]]
  refute_logged ' run '
  refute_logged 'rollout restart'
  refute_logged ' delete '
}

@test "reset --dry-run on dev makes the image check and reports a skew without destroying anything" {
  export STUB_KC_DEPLOY_IMAGE=example.invalid/keycloak@sha256:0000000000000000000000000000000000000000000000000000000000000000
  run "$REPO_ROOT/release.sh" --env dev reset --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"DRY-RUN: a real reset would be refused before it destroys anything"*"the Job would run example.invalid/keycloak,"* ]]
  grep -q ' get deployment keycloak -o json$' "$STUB_LOG"
  refute_logged ' create '
  refute_logged ' delete '
  refute_logged 'rollout restart'
}

@test "reset --dry-run on dev during an unfinished rollout reports it" {
  export STUB_KC_DEPLOY_GENERATION=8 STUB_KC_DEPLOY_OBSERVED=7
  run "$REPO_ROOT/release.sh" --env dev reset --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"DRY-RUN: a real reset would be refused before it destroys anything"*"still in progress"* ]]
}

@test "reset --dry-run on dev with a matching image and a finished rollout reports no refusal" {
  run "$REPO_ROOT/release.sh" --env dev reset --dry-run
  [ "$status" -eq 0 ]
  grep -q ' get deployment keycloak -o json$' "$STUB_LOG"
  [[ "$output" != *"would be refused"* ]]
}

# --- The image is the keycloak container's, wherever it stands in the Deployment ------------------

@test "a keycloak container that is not the first: its image, not the first container's, decides (match)" {
  export STUB_KC_DEPLOY_SIDECAR_IMAGE=example.invalid/sidecar
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 0 ]
  grep -q ' create -f -' "$STUB_LOG"
}

@test "a keycloak container that is not the first: its image, not the first container's, decides (skew)" {
  export STUB_KC_DEPLOY_SIDECAR_IMAGE=example.invalid/keycloak
  export STUB_KC_DEPLOY_IMAGE=example.invalid/keycloak@sha256:0000000000000000000000000000000000000000000000000000000000000000
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"runs $STUB_KC_DEPLOY_IMAGE"* ]]
  refute_logged ' create '
}

@test "an old replica still present (status.replicas above spec.replicas) refuses the Job before kubectl create" {
  export STUB_KC_DEPLOY_CURRENT=2
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"still in progress"*"current 2"* ]]
  refute_logged ' create '
}

@test "a replica not yet updated to the new template refuses the Job before kubectl create" {
  export STUB_KC_DEPLOY_UPDATED=""
  run "$REPO_ROOT/release.sh" --env dev master-users --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"still in progress"*"updated 0"* ]]
  refute_logged ' create '
}

# --- release.sh is wired to the tested functions ---------------------------------------------------

# A full reset cannot run through the stubs, so this pins the two calls the report_outcome cases
# rely on: reset runs master_users_reset_step (gated as the step's comment says), and the script's
# last command is preview_report_outcome, whose failure is the script's exit status. No other line
# of release.sh announces a reset as complete.
@test "release.sh runs reset's master-users step and ends with preview_report_outcome" {
  run grep -c '^  master_users_reset_step$' "$REPO_ROOT/release.sh"
  [ "$output" = 1 ]
  grep -B2 '^  master_users_reset_step$' "$REPO_ROOT/release.sh" | grep -q '^if \$RESET_KC && master_users_enabled "\$ENV_NAME"; then$'
  last="$(grep -v -e '^[[:space:]]*$' -e '^[[:space:]]*#' "$REPO_ROOT/release.sh" | tail -1)"
  echo "last command: $last"
  [ "$last" = 'preview_report_outcome || exit 1' ]
  run grep -n 'reset complete' "$REPO_ROOT/release.sh"
  [ "$status" -ne 0 ]
}

#!/usr/bin/env bats
# release.sh --env: which environment a run acts on. az, kubectl and scutil are
# stubbed (stubs/), so nothing here reaches Azure, the cluster or the VPN; every
# call they receive lands in STUB_LOG, which is what the namespace assertions read.
#
# MASTER_USERS_COMPARE_REF=HEAD points the master-users "checkout equals main" refusal at this
# checkout. Left at its default, origin/main, every verdict that passes the refusal would depend on
# whether this clone's origin/main differs from the checkout in charts/bdi-keycloak or an
# environment's keycloak.values.yaml: true on a branch behind a release commit, false on main
# itself. With HEAD the refusal never fires, so a reset of dev, tst or acc always reaches the
# read-only image and rollout check of deployment/keycloak in that environment's Keycloak namespace.
#
# Run: nix-shell -p bats python3 --run 'bats scripts/test/'

load hermetic-stubs

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  export STUB_LOG="$BATS_TEST_TMPDIR/stub.log"
  : >"$STUB_LOG"
  export PATH="$BATS_TEST_DIRNAME/stubs:$PATH"
  hermetic_stubs "$BATS_TEST_DIRNAME/stubs"
  export MASTER_USERS_COMPARE_REF=HEAD
}

# Every namespace a kubectl call targeted, one per line.
kubectl_namespaces() {
  grep '^kubectl ' "$STUB_LOG" | grep -o -- ' -n [^ ]*' | awk '{print $2}' | sort -u
}

@test "no --env: a run acts on preview with preview's coordinates; the build goes to dev" {
  # A build goes only to dev, the ladder's first rung: without --env, deploy names preview's source.
  run "$REPO_ROOT/release.sh" deploy --no-version --dry-run --keycloak
  [ "$status" -eq 2 ]
  [[ "$output" == *"preview takes only a promotion from tst"* ]]
  [ ! -s "$STUB_LOG" ]
  run "$REPO_ROOT/release.sh" reset --dry-run --db-only
  [ "$status" -eq 0 ]
  [[ "$output" == *"Environment preview"* ]]
  [[ "$output" == *"namespaces  asr keycloak mailpit"* ]]
  [[ "$output" == *"https://asr.preview.inlandbase.com https://id.preview.inlandbase.com https://mail.preview.inlandbase.com"* ]]
  [[ "$output" == *"databases   asr keycloak"* ]]
  [ "$(kubectl_namespaces)" = "$(printf 'argocd\nasr')" ]
  # The build itself, on dev; its tags are the shared ones.
  : >"$STUB_LOG"
  run "$REPO_ROOT/release.sh" --env dev deploy --no-version --dry-run --keycloak
  [ "$status" -eq 0 ]
  [[ "$output" == *"-f asr-service/pom.xml clean package"*"-Dquarkus.container-image.tag=1.0.0-SNAPSHOT -D"* ]]
  [[ "$output" == *"-f asr-participant-portal/pom.xml clean package"*"-Dquarkus.container-image.tag=1.0.0-SNAPSHOT -D"* ]]
  [[ "$output" == *"-f asr-admin-portal/pom.xml clean package"*"-Dquarkus.container-image.tag=1.0.0-SNAPSHOT -D"* ]]
  [[ "$output" == *"image tag   1.0.0-SNAPSHOT (Keycloak bdi/keycloak:26.8.2-1.0.0-SNAPSHOT)"* ]]
  [[ "$output" == *"--image bdi/keycloak:26.8.2-1.0.0-SNAPSHOT keycloak/docker"* ]]
  # ACR's dependency scanner rejects FROM --platform: it builds from the stripped copy.
  [[ "$output" == *"--file keycloak/docker/Dockerfile.acr "* ]]
  # The schema is migrated by the backend image's initContainer; no separate migrations image.
  [[ "$output" != *"asr-migrations"* ]]
  [ "$(kubectl_namespaces)" = "$(printf 'argocd\nasr-dev')" ]
}

@test "--env tst: a run prints and uses only tst's coordinates; a build to tst is refused" {
  run "$REPO_ROOT/release.sh" --env tst deploy --no-version --dry-run --keycloak
  [ "$status" -eq 2 ]
  [[ "$output" == *"tst takes only a promotion from dev: ./release.sh --env tst release --from dev"* ]]
  [ ! -s "$STUB_LOG" ]
  run "$REPO_ROOT/release.sh" --env tst reset --dry-run --db-only
  [ "$status" -eq 0 ]
  [[ "$output" == *"Environment tst"* ]]
  [[ "$output" == *"namespaces  asr-tst keycloak-tst mailpit-tst"* ]]
  [[ "$output" == *"https://asr.tst.preview.inlandbase.com https://id.tst.preview.inlandbase.com https://mail.tst.preview.inlandbase.com"* ]]
  [[ "$output" == *"databases   asr_tst keycloak_tst"* ]]
  [[ "$output" == *"image tag   1.0.0-SNAPSHOT (Keycloak bdi/keycloak:26.8.2-1.0.0-SNAPSHOT)"* ]]
  [[ "$output" != *"1.0.0-SNAPSHOT-"* ]]
  [[ "$output" != *"//asr.preview.inlandbase.com"* ]]
  [[ "$output" != *"//id.preview.inlandbase.com"* ]]
  [ "$(kubectl_namespaces)" = "$(printf 'argocd\nasr-tst')" ]
  # The Argo source check reads tst's own Applications, not preview's.
  grep -q 'get application asr-tst ' "$STUB_LOG"
  ! grep -q 'get application asr ' "$STUB_LOG" || false
  # A reset that includes Keycloak reads tst's Keycloak Application too.
  : >"$STUB_LOG"
  run "$REPO_ROOT/release.sh" --env tst reset --dry-run
  [ "$status" -eq 0 ]
  grep -q 'get application keycloak-tst ' "$STUB_LOG"
  ! grep -q 'get application keycloak ' "$STUB_LOG" || false
}

@test "--env=acc and an --env after the command select the same environment" {
  run "$REPO_ROOT/release.sh" --env=acc reset --dry-run --db-only
  [ "$status" -eq 0 ]
  [[ "$output" == *"Environment acc"* ]]
  run "$REPO_ROOT/release.sh" reset --dry-run --db-only --env acc
  [ "$status" -eq 0 ]
  [[ "$output" == *"Environment acc"* ]]
  run "$REPO_ROOT/release.sh" deploy --no-version --dry-run --env acc
  [ "$status" -eq 2 ]
  [[ "$output" == *"acc takes only a promotion from preview"* ]]
  run "$REPO_ROOT/release.sh" deploy --no-version --dry-run --env dev
  [ "$status" -eq 0 ]
  [[ "$output" == *"Environment dev"* ]]
  [[ "$output" == *"-f asr-service/pom.xml clean package"*"-Dquarkus.container-image.tag=1.0.0-SNAPSHOT -D"* ]]
}

@test "every environment builds and pushes the one shared tag set" {
  # Only dev builds (the ladder's first rung); every environment's coordinates name the same tags.
  for e in preview tst acc; do
    run "$REPO_ROOT/release.sh" --env "$e" deploy --no-version --dry-run --keycloak
    [ "$status" -eq 2 ]
    run "$REPO_ROOT/release.sh" --env "$e" reset --dry-run --db-only
    [ "$status" -eq 0 ]
    [[ "$output" == *"image tag   1.0.0-SNAPSHOT (Keycloak bdi/keycloak:26.8.2-1.0.0-SNAPSHOT)"* ]]
  done
  for e in dev; do
    : >"$STUB_LOG"
    run "$REPO_ROOT/release.sh" --env "$e" deploy --no-version --dry-run --keycloak
    [ "$status" -eq 0 ]
    [[ "$output" == *"Environment $e"* ]]
    [[ "$output" == *"image tag   1.0.0-SNAPSHOT (Keycloak bdi/keycloak:26.8.2-1.0.0-SNAPSHOT)"* ]]
    [[ "$output" == *"-f asr-service/pom.xml clean package"*"-Dquarkus.container-image.tag=1.0.0-SNAPSHOT -D"* ]]
    [[ "$output" == *"-f asr-participant-portal/pom.xml clean package"*"-Dquarkus.container-image.tag=1.0.0-SNAPSHOT -D"* ]]
    [[ "$output" == *"-f asr-admin-portal/pom.xml clean package"*"-Dquarkus.container-image.tag=1.0.0-SNAPSHOT -D"* ]]
    [[ "$output" == *"--image bdi/keycloak:26.8.2-1.0.0-SNAPSHOT keycloak/docker"* ]]
    [[ "$output" != *"1.0.0-SNAPSHOT-"* ]]
  done
}

@test "--env tst: reset --dry-run touches only tst's namespaces and names tst in the warning" {
  run "$REPO_ROOT/release.sh" --env tst reset --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"in TST (https://asr.tst.preview.inlandbase.com / https://id.tst.preview.inlandbase.com)"* ]]
  [[ "$output" == *"the asr_tst database"* ]]
  # keycloak-tst is read once, by the master-users step's pre-destroy check: a get of
  # deployment/keycloak, no write.
  [ "$(kubectl_namespaces)" = "$(printf 'argocd\nasr-tst\nkeycloak-tst')" ]
  [ "$(grep -c -- ' -n keycloak-tst ' "$STUB_LOG")" -eq 1 ]
  grep -q -- ' -n keycloak-tst get deployment keycloak -o json$' "$STUB_LOG"
}

@test "--env dev while dev is not switched on: stops before building, names the switch" {
  export STUB_ARGO_APPS_ABSENT=true
  run "$REPO_ROOT/release.sh" --env dev deploy --no-version --dry-run
  [ "$status" -eq 1 ]
  [[ "$output" == *"dev is not switched on: argocd/asr-dev does not exist"* ]]
  [[ "$output" == *"apps-standby/"* ]]
  [[ "$output" != *"DRY-RUN"* ]]
  run grep -q 'acr build' "$STUB_LOG"
  [ "$status" -eq 1 ]
}

@test "preview does not depend on the switch-on check" {
  export STUB_ARGO_APPS_ABSENT=true
  run "$REPO_ROOT/release.sh" reset --dry-run --db-only
  [ "$status" -eq 0 ]
}

@test "--env bogus: exits non-zero with usage before any az or kubectl call" {
  run "$REPO_ROOT/release.sh" --env bogus deploy
  [ "$status" -eq 2 ]
  [[ "$output" == *"Unknown environment: bogus (expected preview, dev, tst or acc)"* ]]
  [[ "$output" == *"Usage:"* ]]
  [ ! -s "$STUB_LOG" ]
}

@test "--env with no value: exits non-zero before any az or kubectl call" {
  run "$REPO_ROOT/release.sh" deploy --env
  [ "$status" -eq 2 ]
  [[ "$output" == *"--env needs a value"* ]]
  [ ! -s "$STUB_LOG" ]
}

@test "--env acc reset --dry-run deletes only asr-participant, asr-admin and quarkus" {
  run "$REPO_ROOT/release.sh" --env acc reset --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"DELETE realms asr-participant asr-admin quarkus"* ]]
  # Only the realm-bearing lines: the output also carries the commit subject, which may say anything.
  realm_lines="$(grep -E 'About to DESTROY|DRY-RUN: would .*DELETE realms' <<<"$output")"
  [ -n "$realm_lines" ]
  [[ "$realm_lines" != *"eherkenning-sim"* ]]
}

@test "--env preview|dev|tst reset --dry-run still name all three realms" {
  for e in preview dev tst; do
    run "$REPO_ROOT/release.sh" --env "$e" reset --dry-run
    [ "$status" -eq 0 ]
    [[ "$output" == *"DELETE realms asr-participant eherkenning-sim asr-admin quarkus"* ]]
  done
}

@test "preview_select_env sets REALMS per environment" {
  source "$REPO_ROOT/preview-lib.sh"
  preview_select_env acc
  [ "${REALMS[*]}" = "asr-participant asr-admin" ]
  [ "${ABSENT_REALMS[*]}" = "eherkenning-sim" ]
  preview_select_env tst
  [ "${REALMS[*]}" = "asr-participant eherkenning-sim asr-admin" ]
  [ "${#ABSENT_REALMS[@]}" -eq 0 ]
}

@test "no second hard-coded realm list outside preview_select_env" {
  [ "$(grep -c 'eherkenning-sim' "$REPO_ROOT/release.sh")" -eq 0 ]
  # No realm-name literal in preview-lib.sh outside the preview_select_env function body.
  outside="$(awk '/^preview_select_env\(\)/{f=1} !f{print} f&&/^}/{f=0}' "$REPO_ROOT/preview-lib.sh" | grep -v '^ *#' | grep -E 'eherkenning-sim|asr-participant|asr-admin' || true)"
  [ -z "$outside" ]
}

@test "verify on acc: eherkenning-sim answering 200 is a FAIL, 404 is OK" {
  # preview-lib.sh defines its own run(), shadowing bats' — capture by hand.
  source "$REPO_ROOT/preview-lib.sh"
  preview_select_env acc
  export STUB_CURL_STATUS="quarkus=404 eherkenning-sim=200"
  output="$(preview_verify_realms 2>&1)"
  [[ "$output" == *"FAIL  realm eherkenning-sim answers (200) on acc"* ]]
  [[ "$output" != *"realm eherkenning-sim re-imported"* ]]
  PREVIEW_FAIL=0
  export STUB_CURL_STATUS="quarkus=404 eherkenning-sim=404"
  output="$(preview_verify_realms 2>&1)"
  [[ "$output" != *FAIL* ]]
  [[ "$output" == *"OK  realm eherkenning-sim is absent on acc"* ]]
}

@test "verify on tst: a missing eherkenning-sim realm is a FAIL" {
  source "$REPO_ROOT/preview-lib.sh"
  preview_select_env tst
  export STUB_CURL_STATUS="quarkus=404 eherkenning-sim=404"
  output="$(preview_verify_realms 2>&1)"
  [[ "$output" == *"FAIL  realm eherkenning-sim re-imported -> 404"* ]]
}

@test "one image tag, one source: the build's tags equal the charts' and every deployed values file's" {
  source "$REPO_ROOT/preview-lib.sh"
  asr_tag="$(yq -r '.imageTag' "$REPO_ROOT/charts/bdi-asr/values.yaml")"
  kc_tag="$(yq -r '.image.tag' "$REPO_ROOT/charts/bdi-keycloak/values.yaml")"
  [ -n "$asr_tag" ] && [ "$asr_tag" != null ]
  [ -n "$kc_tag" ] && [ "$kc_tag" != null ]
  bad=""
  for e in preview dev tst acc; do
    preview_select_env "$e"
    [ "$TAG" = "$asr_tag" ] || bad+="$e builds tag $TAG, charts/bdi-asr/values.yaml has imageTag $asr_tag"$'\n'
    [ "${KC_IMAGE#*:}" = "$kc_tag" ] || bad+="$e builds $KC_IMAGE, charts/bdi-keycloak/values.yaml has image.tag $kc_tag"$'\n'
  done
  for f in "$REPO_ROOT"/ctn-deploy/envs/*/keycloak.values.yaml; do
    t="$(yq -r '.image.tag' "$f")"
    [ "$t" = "$kc_tag" ] || bad+="${f#"$REPO_ROOT"/} sets image.tag $t, the build pushes $kc_tag"$'\n'
  done
  for f in "$REPO_ROOT"/ctn-deploy/envs/*/asr.values.yaml; do
    [ "$(yq -r 'has("imageTag")' "$f")" = false ] || bad+="${f#"$REPO_ROOT"/} sets imageTag $(yq -r '.imageTag' "$f")"$'\n'
  done
  printf '%s' "$bad"
  [ -z "$bad" ]
}

# preview_report_source: which of the Application's fields the preflight reads. OK or DIFFERS both
# name argocd/<app>; asserting on that line keeps the tests independent of a dirty working tree.
@test "preflight reads a multi-source Application's revisions[] and sources[].path" {
  export STUB_ARGO_SYNC_REVISIONS="$(git -C "$REPO_ROOT" rev-parse HEAD)"
  export STUB_ARGO_SOURCES_PATHS=charts/bdi-asr
  run "$REPO_ROOT/release.sh" --env dev deploy --no-version --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"argocd/asr-dev: charts/bdi-asr"* || "$output" == *"argocd/asr-dev serves charts/bdi-asr"* ]]
  [[ "$output" != *"could not read argocd/asr-dev"* ]]
}

@test "preflight pairs a multi-source revision with the first source that has a path" {
  export STUB_ARGO_SYNC_REVISIONS="$(git -C "$REPO_ROOT" rev-parse HEAD~1)"$'\n'"$(git -C "$REPO_ROOT" rev-parse HEAD)"
  export STUB_ARGO_SOURCES_PATHS=$'\ncharts/bdi-asr'
  run "$REPO_ROOT/release.sh" --env dev deploy --no-version --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"argocd/asr-dev: charts/bdi-asr"* || "$output" == *"argocd/asr-dev serves charts/bdi-asr"* ]]
  # "Local HEAD:" also prints HEAD's sha, so anchor on the OK/DIFFERS wording.
  short="$(git -C "$REPO_ROOT" rev-parse --short=7 HEAD)"
  [[ "$output" == *"(synced $short)"* || "$output" == *"from $short, which DIFFERS"* ]]
  [[ "$output" != *"could not read argocd/asr-dev"* ]]
}

@test "preflight still reads a single-source Application" {
  export STUB_ARGO_SYNC_REVISION="$(git -C "$REPO_ROOT" rev-parse HEAD)"
  export STUB_ARGO_SOURCE_PATH=charts/bdi-asr
  run "$REPO_ROOT/release.sh" --env dev deploy --no-version --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"argocd/asr-dev: charts/bdi-asr"* || "$output" == *"argocd/asr-dev serves charts/bdi-asr"* ]]
  [[ "$output" != *"could not read argocd/asr-dev"* ]]
}

# A multi-source Application: source 1 is the chart (path), source 2 only a ref whose files the
# chart's valueFiles read as $values/<path>. The chart path is synced at HEAD in both cases below.
multi_source_values() { # revision the values ref is synced at
  export STUB_ARGO_SYNC_REVISIONS="$(git -C "$REPO_ROOT" rev-parse HEAD)"$'\n'"$1"
  export STUB_ARGO_SOURCES_PATHS=$'charts/bdi-asr\n'
  export STUB_ARGO_SOURCES_REFS=$'\nvalues'
  export STUB_ARGO_VALUE_FILES='$values/ctn-deploy/envs/dev/asr.values.yaml'
}

# The values-file comparison runs in a scratch git repo, so a test edits files there and never in
# the live checkout. $old is the revision the values ref is "synced at".
scratch_values_repo() {
  scratch="$BATS_TEST_TMPDIR/scratch"
  mkdir -p "$scratch/ctn-deploy/envs/dev" "$scratch/realms"
  echo "a: 1" >"$scratch/ctn-deploy/envs/dev/asr.values.yaml"
  echo '{"realm":"r"}' >"$scratch/realms/r.json"
  git -C "$scratch" init -q
  git -C "$scratch" add -A
  git -C "$scratch" -c user.name=t -c user.email=t@example.invalid commit -q -m scratch
  old="$(git -C "$scratch" rev-parse HEAD)"
  export STUB_ARGO_SYNC_REVISIONS="$old"$'\n'"$old"
  export STUB_ARGO_SOURCES_REFS=$'\nvalues'
  export STUB_ARGO_VALUE_FILES='$values/ctn-deploy/envs/dev/asr.values.yaml'
  export STUB_ARGO_FILE_PARAMETERS='$values/realms/r.json'
}

report_values_files() {
  run bash -c 'cd "$1" && source "$2/preview-lib.sh" && preview_report_values_files asr "$3" 2>&1' _ "$scratch" "$REPO_ROOT" "$old"
}

@test "values-file check warns naming a \$values valueFiles entry that differs from the synced revision" {
  scratch_values_repo
  echo "a: 2" >"$scratch/ctn-deploy/envs/dev/asr.values.yaml"
  report_values_files
  echo "$output"
  [[ "$output" == *"values file ctn-deploy/envs/dev/asr.values.yaml from ${old:0:7}, which DIFFERS"* ]]
  [[ "$output" != *"values file(s) match your checkout"* ]]
}

@test "values-file check warns naming a fileParameters file that differs while the valueFiles entry matches" {
  scratch_values_repo
  echo '{"realm":"changed"}' >"$scratch/realms/r.json"
  report_values_files
  echo "$output"
  [[ "$output" == *"values file realms/r.json from ${old:0:7}, which DIFFERS"* ]]
  [[ "$output" != *"asr.values.yaml from"* ]]
  [[ "$output" != *"values file(s) match your checkout"* ]]
}

@test "values-file check counts valueFiles and fileParameters entries in its OK line when both match" {
  scratch_values_repo
  report_values_files
  echo "$output"
  [[ "$output" == *"OK  argocd/asr: 2 values file(s) match your checkout"* ]]
  [[ "$output" != *"WARNING"* ]]
}

@test "values-file check warns naming a referenced file that exists neither in the checkout nor at the revision" {
  scratch_values_repo
  export STUB_ARGO_FILE_PARAMETERS='$values/realms/gone.json'
  report_values_files
  echo "$output"
  [[ "$output" == *"WARNING: argocd/asr reads values file realms/gone.json, which exists neither in your checkout nor at ${old:0:7}"* ]]
  [[ "$output" != *"values file(s) match your checkout"* ]]
}

@test "preflight prints an OK line when every \$values file equals the synced revision" {
  multi_source_values "$(git -C "$REPO_ROOT" rev-parse HEAD)"
  run "$REPO_ROOT/release.sh" --env dev deploy --no-version --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"OK  argocd/asr-dev: 1 values file(s) match your checkout"* ]]
  [[ "$output" != *"values file ctn-deploy"* ]]
}

@test "preflight warns 'could not read' only when no field set exists" {
  run "$REPO_ROOT/release.sh" --env dev deploy --no-version --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"could not read argocd/asr-dev"* ]]
}

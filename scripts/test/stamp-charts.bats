#!/usr/bin/env bats
# scripts/publish/stamp-charts.sh against fixture charts: before the reusable OCI publish workflow
# packages a chart, its `version` becomes the version being published, and `appVersion` becomes it
# too only for a chart whose application is the one being published. bdi-keycloak keeps upstream
# Keycloak's version as appVersion (TDR-CORE-0092). The published artifacts share one version
# (TDR-INLANDBASE-0087's lockstep amendment), so a chart's default image is the one published with it, and a
# requires.* range is the published version's x.y line. bdi-asr names no default image: the
# neutral images it would point at are not published yet, and CTN's are private.
#
# Run: nix-shell -p bats --run 'bats scripts/test/stamp-charts.bats'

bats_require_minimum_version 1.5.0

load hermetic-stubs

setup() {
  hermetic_bash_at_least_4_1 "${BASH_VERSINFO[0]}" "${BASH_VERSINFO[1]}"
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRIPT="$REPO_ROOT/scripts/publish/stamp-charts.sh"
  C="$BATS_TEST_TMPDIR/charts"
  chart bdi-asr 0.1.0 '"1.0.0-SNAPSHOT"'
  chart bdi-keycloak 1.0.0-SNAPSHOT '"26.8.2"'
  cat >"$C/bdi-keycloak/values.yaml" <<EOF
# The image: block below is what --image rewrites.
image:
  repository: acr.example/bdi/keycloak
  tag: 26.8.2-1.0.0-SNAPSHOT
  digest: ""
sidecar:
  image:
    repository: other.example/sidecar
    tag: "9"
EOF
  cat >"$C/bdi-asr/values.yaml" <<EOF
# Tag shared by the three images.
imageTag: 1.0.0-SNAPSHOT
images:
  api: acr.example/bdi/asr
  # The participant portal.
  participantPortal: acr.example/bdi/asr-frontend
  adminPortal: acr.example/bdi/asr-admin-portal
imageTags:
  api: ""
  participantPortal: "pp-1"
smoke:
  image: other.example/curl
EOF
}

chart() { # name version appVersion
  mkdir -p "$C/$1"
  cat >"$C/$1/Chart.yaml" <<EOF
apiVersion: v2
name: $1
description: A chart whose description mentions version: and appVersion: in passing.
type: application
version: $2
appVersion: $3
annotations:
  requires.keycloak: ">=1.0.0-0 <2.0.0"
EOF
}

value() { # chart key
  sed -n "s/^$2: *//p" "$C/$1/Chart.yaml"
}

range() { # chart
  sed -n 's/^  requires\.keycloak: *//p' "$C/$1/Chart.yaml"
}

stamp() { # args...
  run --separate-stderr "$SCRIPT" "$@"
}

@test "every chart gets the published version" {
  stamp --version 1.3.0 "$C/bdi-asr" "$C/bdi-keycloak"
  [ "$status" -eq 0 ]
  [ "$(value bdi-asr version)" = 1.3.0 ]
  [ "$(value bdi-keycloak version)" = 1.3.0 ]
}

@test "a chart named with --app-version-of gets the published version as appVersion too" {
  stamp --version 1.3.0 --app-version-of bdi-asr "$C/bdi-asr" "$C/bdi-keycloak"
  [ "$status" -eq 0 ]
  [ "$(value bdi-asr appVersion)" = '"1.3.0"' ]
}

@test "bdi-keycloak keeps upstream Keycloak's version as appVersion" {
  stamp --version 1.3.0 --app-version-of bdi-asr "$C/bdi-asr" "$C/bdi-keycloak"
  [ "$status" -eq 0 ]
  [ "$(value bdi-keycloak version)" = 1.3.0 ]
  [ "$(value bdi-keycloak appVersion)" = '"26.8.2"' ]
}

@test "a version with a prerelease part or a fourth number is refused, and no chart changes" {
  # Only numbers and dots are published (TDR-CORE-0092), and Helm needs exactly three of them.
  local version
  for version in 1.3.0-rc.1 1.3.0-alpha.4.g0123456789ab 1.3.0.4; do
    stamp --version "$version" "$C/bdi-asr"
    [ "$status" -eq 2 ]
    [[ "$stderr" == *"--version"* ]]
  done
  [ "$(value bdi-asr version)" = 0.1.0 ]
}

@test "only the top-level version and appVersion lines change" {
  stamp --version 1.3.0 --app-version-of bdi-asr "$C/bdi-asr"
  [ "$status" -eq 0 ]
  grep -qx 'description: A chart whose description mentions version: and appVersion: in passing.' "$C/bdi-asr/Chart.yaml"
  grep -qx '  requires.keycloak: ">=1.0.0-0 <2.0.0"' "$C/bdi-asr/Chart.yaml"
  [ "$(grep -c . "$C/bdi-asr/Chart.yaml")" -eq 8 ]
}

@test "a version with build metadata or a SNAPSHOT is refused, and no chart changes" {
  stamp --version 1.3.0+2 "$C/bdi-asr"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"--version"* ]]
  stamp --version 1.3.0-SNAPSHOT "$C/bdi-asr"
  [ "$status" -eq 2 ]
  [ "$(value bdi-asr version)" = 0.1.0 ]
}

@test "a chart directory without a Chart.yaml is refused, before any chart changes" {
  stamp --version 1.3.0 "$C/bdi-asr" "$C/absent"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"absent"* ]]
  [ "$(value bdi-asr version)" = 0.1.0 ]
}

@test "an --app-version-of that names no given chart is refused" {
  stamp --version 1.3.0 --app-version-of bdi-asr "$C/bdi-keycloak"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"bdi-asr"* ]]
  [ "$(value bdi-keycloak version)" = 1.0.0-SNAPSHOT ]
}

@test "a chart without a top-level version line is refused" {
  sed -i '/^version:/d' "$C/bdi-asr/Chart.yaml"
  stamp --version 1.3.0 "$C/bdi-asr"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"version"* ]]
}

@test "no chart is refused" {
  stamp --version 1.3.0
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"usage"* ]]
}

@test "--image sets the chart's top-level image repository and tag, and nothing else" {
  stamp --version 1.3.0 --image bdi-keycloak=ghcr.io/bdinetwork/bdi-keycloak:26.8.2-1.3.0 "$C/bdi-keycloak"
  [ "$status" -eq 0 ]
  grep -qx '  repository: ghcr.io/bdinetwork/bdi-keycloak' "$C/bdi-keycloak/values.yaml"
  grep -qx '  tag: 26.8.2-1.3.0' "$C/bdi-keycloak/values.yaml"
  grep -qx '  digest: ""' "$C/bdi-keycloak/values.yaml"
  grep -qx '    repository: other.example/sidecar' "$C/bdi-keycloak/values.yaml"
  grep -qx '    tag: "9"' "$C/bdi-keycloak/values.yaml"
  [ "$(grep -c . "$C/bdi-keycloak/values.yaml")" -eq 9 ]
}

@test "--image without a repository:tag reference is refused, and no chart changes" {
  stamp --version 1.3.0 --image bdi-keycloak=ghcr.io/bdinetwork/bdi-keycloak "$C/bdi-asr" "$C/bdi-keycloak"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"--image"* ]]
  [ "$(value bdi-asr version)" = 0.1.0 ]
}

@test "--image with a sed-special character in the reference is refused, and no chart changes" {
  for ref in 'ghcr.io/bdinetwork/x&y:1' 'ghcr.io/bdinetwork/a|b:1' 'ghcr.io/bdinetwork/x:1&y' 'ghcr.io/bdinetwork/x:a|b'; do
    stamp --version 1.3.0 --image "bdi-keycloak=$ref" "$C/bdi-keycloak"
    [ "$status" -eq 2 ]
    [[ "$stderr" == *"--image"* ]]
    grep -qx '  repository: acr.example/bdi/keycloak' "$C/bdi-keycloak/values.yaml"
    grep -qx '  tag: 26.8.2-1.0.0-SNAPSHOT' "$C/bdi-keycloak/values.yaml"
    [ "$(value bdi-keycloak version)" = 1.0.0-SNAPSHOT ]
  done
}

@test "--image accepts a registry with a port" {
  stamp --version 1.3.0 --image bdi-keycloak=localhost:5000/bdinetwork/bdi-keycloak:26.8.2-1.3.0 "$C/bdi-keycloak"
  [ "$status" -eq 0 ]
  grep -qx '  repository: localhost:5000/bdinetwork/bdi-keycloak' "$C/bdi-keycloak/values.yaml"
  grep -qx '  tag: 26.8.2-1.3.0' "$C/bdi-keycloak/values.yaml"
}

@test "--image for a chart whose values.yaml has no top-level image block is refused, and no chart changes" {
  stamp --version 1.3.0 --image bdi-asr=ghcr.io/bdinetwork/x:1 "$C/bdi-asr" "$C/bdi-keycloak"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"bdi-asr"* ]]
  [ "$(value bdi-keycloak version)" = 1.0.0-SNAPSHOT ]
}

@test "--image for a chart not among the given directories is refused" {
  stamp --version 1.3.0 --image bdi-keycloak=ghcr.io/bdinetwork/x:1 "$C/bdi-asr"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"bdi-keycloak"* ]]
  [ "$(value bdi-asr version)" = 0.1.0 ]
}

@test "--requires-range-of sets every requires.* range of that chart to the version's x.y line" {
  stamp --version 1.3.4 --requires-range-of bdi-asr "$C/bdi-asr" "$C/bdi-keycloak"
  [ "$status" -eq 0 ]
  [ "$(range bdi-asr)" = '">=1.3.0-0 <1.4.0"' ]
  [ "$(range bdi-keycloak)" = '">=1.0.0-0 <2.0.0"' ]
}

@test "--requires-range-of a chart without a requires annotation is refused, and no chart changes" {
  sed -i '/requires\./d' "$C/bdi-asr/Chart.yaml"
  stamp --version 1.3.0 --requires-range-of bdi-asr "$C/bdi-asr"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"requires"* ]]
  [ "$(value bdi-asr version)" = 0.1.0 ]
}

@test "--clear-images empties the chart's imageTag and every images entry, and nothing else" {
  stamp --version 1.3.0 --clear-images bdi-asr "$C/bdi-asr" "$C/bdi-keycloak"
  [ "$status" -eq 0 ]
  grep -qx 'imageTag: ""' "$C/bdi-asr/values.yaml"
  grep -qx '  api: ""' "$C/bdi-asr/values.yaml"
  grep -qx '  participantPortal: ""' "$C/bdi-asr/values.yaml"
  grep -qx '  adminPortal: ""' "$C/bdi-asr/values.yaml"
  grep -qx '  # The participant portal.' "$C/bdi-asr/values.yaml"
  grep -qx '  participantPortal: "pp-1"' "$C/bdi-asr/values.yaml"
  grep -qx '  image: other.example/curl' "$C/bdi-asr/values.yaml"
  [ "$(grep -c . "$C/bdi-asr/values.yaml")" -eq 12 ]
  run grep -E 'acr\.example|SNAPSHOT' "$C/bdi-asr/values.yaml"
  [ "$status" -eq 1 ]
  grep -qx '  repository: acr.example/bdi/keycloak' "$C/bdi-keycloak/values.yaml"
}

@test "--clear-images for a chart whose values.yaml has no imageTag or images block is refused, and no chart changes" {
  stamp --version 1.3.0 --clear-images bdi-keycloak "$C/bdi-asr" "$C/bdi-keycloak"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"--clear-images bdi-keycloak"* ]]
  [ "$(value bdi-asr version)" = 0.1.0 ]
  sed -i '/^imageTag:/d' "$C/bdi-asr/values.yaml"
  stamp --version 1.3.0 --clear-images bdi-asr "$C/bdi-asr"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"imageTag"* ]]
  grep -qx '  api: acr.example/bdi/asr' "$C/bdi-asr/values.yaml"
}

@test "--clear-images for an images block with a nested entry is refused, and no chart changes" {
  sed -i 's|^  api: acr.example/bdi/asr|  api:\n    repository: acr.example/bdi/asr|' "$C/bdi-asr/values.yaml"
  stamp --version 1.3.0 --clear-images bdi-asr "$C/bdi-asr"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"nested"* ]]
  [ "$(value bdi-asr version)" = 0.1.0 ]
  grep -qx '    repository: acr.example/bdi/asr' "$C/bdi-asr/values.yaml"
}

@test "--clear-images for an images block whose only entry has no key is refused as having no entries" {
  sed -i '/^  participantPortal: acr/d;/^  adminPortal:/d;s|^  api: acr.example/bdi/asr|  : acr.example/bdi/asr|' "$C/bdi-asr/values.yaml"
  stamp --version 1.3.0 --clear-images bdi-asr "$C/bdi-asr"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"images block with entries"* ]]
}

@test "--clear-images for an imageTag written over more than one line is refused, and no chart changes" {
  sed -i 's|^imageTag: 1.0.0-SNAPSHOT|imageTag: >-\n  1.0.0-SNAPSHOT|' "$C/bdi-asr/values.yaml"
  stamp --version 1.3.0 --clear-images bdi-asr "$C/bdi-asr"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"imageTag"*"one line"* ]]
  [ "$(value bdi-asr version)" = 0.1.0 ]
  grep -qx '  1.0.0-SNAPSHOT' "$C/bdi-asr/values.yaml"
}

@test "--clear-images keeps a deeper-indented comment in the images block" {
  sed -i 's|^  # The participant portal.|    # The participant portal, indented deeper.|' "$C/bdi-asr/values.yaml"
  stamp --version 1.3.0 --clear-images bdi-asr "$C/bdi-asr"
  [ "$status" -eq 0 ]
  grep -qx '    # The participant portal, indented deeper.' "$C/bdi-asr/values.yaml"
  grep -qx '  participantPortal: ""' "$C/bdi-asr/values.yaml"
}

@test "--clear-images for an images key it cannot empty is refused, and no chart changes" {
  sed -i 's|^  adminPortal:|  "admin-portal":|' "$C/bdi-asr/values.yaml"
  stamp --version 1.3.0 --clear-images bdi-asr "$C/bdi-asr"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *'"admin-portal"'* ]]
  [ "$(value bdi-asr version)" = 0.1.0 ]
  grep -qx '  api: acr.example/bdi/asr' "$C/bdi-asr/values.yaml"
}

@test "--clear-images for a chart not among the given directories is refused" {
  stamp --version 1.3.0 --clear-images bdi-asr "$C/bdi-keycloak"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"bdi-asr"* ]]
  [ "$(value bdi-keycloak version)" = 1.0.0-SNAPSHOT ]
}

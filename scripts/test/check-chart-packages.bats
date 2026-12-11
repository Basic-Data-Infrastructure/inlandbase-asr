#!/usr/bin/env bats
# scripts/publish/check-chart-packages.sh against fixture chart packages: before the reusable OCI
# publish workflow pushes the charts, no package may name a SNAPSHOT (none crosses repositories,
# TDR-CORE-0092) or CTN's private registry (azurecr.io), and a chart that names no default image must
# refuse a render that sets none, naming the value to set. helm is a stub: the real render of an
# empty image is charts/bdi-asr/test-render.sh's.
#
# Run: nix-shell -p bats --run 'bats scripts/test/check-chart-packages.bats'

bats_require_minimum_version 1.5.0

load hermetic-stubs

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRIPT="$REPO_ROOT/scripts/publish/check-chart-packages.sh"
  STUBS="$BATS_TEST_TMPDIR/stubs"
  mkdir -p "$STUBS"
  # STUB_HELM_EXIT is the exit status of `helm template`, STUB_HELM_STDERR what it writes to stderr.
  cat >"$STUBS/helm" <<'EOF'
#!/usr/bin/env bash
echo "helm $*" >>"$STUB_LOG"
printf '%s' "${STUB_HELM_STDERR:-}" >&2
exit "${STUB_HELM_EXIT:-0}"
EOF
  chmod +x "$STUBS/helm"
  export PATH="$STUBS:$PATH" STUB_LOG="$BATS_TEST_TMPDIR/helm.log"
  hermetic_stubs "$STUBS"
  : >"$STUB_LOG"
  P="$BATS_TEST_TMPDIR/packages"
  mkdir -p "$P"
  package bdi-asr 'imageTag: ""\nimages:\n  api: ""\n'
  package bdi-keycloak 'image:\n  repository: ghcr.io/bdinetwork/bdi-keycloak\n  tag: 26.8.2-1.3.0\n'
  export STUB_HELM_EXIT=1 STUB_HELM_STDERR='Error: images.api is empty: set it'
}

package() { # name values-yaml (printf format) [extra-file content]
  local src="$BATS_TEST_TMPDIR/src/$1"
  mkdir -p "$src/templates"
  printf 'apiVersion: v2\nname: %s\nversion: 1.3.0\n' "$1" >"$src/Chart.yaml"
  printf "$2" >"$src/values.yaml"
  [[ -z "${3:-}" ]] || printf '%s\n' "$4" >"$src/$3"
  tar -czf "$P/$1-1.3.0.tgz" -C "$BATS_TEST_TMPDIR/src" "$1"
}

check() { # args...
  run --separate-stderr "$SCRIPT" "$@"
}

@test "clean packages, and a chart without default images that refuses to render, pass" {
  check --needs-images bdi-asr "$P"
  [ "$status" -eq 0 ]
  [[ "$output" == OK:* ]]
  grep -q "helm template .*bdi-asr-1.3.0.tgz" "$STUB_LOG"
}

@test "a SNAPSHOT in any file of a package is a finding naming the chart, file and line" {
  package bdi-keycloak 'image:\n  tag: 26.8.2-1.0.0-SNAPSHOT\n'
  check --needs-images bdi-asr "$P"
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-keycloak: values.yaml:2:"*"SNAPSHOT"* ]]
}

@test "a snapshot or registry in any letter case is a finding" {
  package bdi-keycloak 'image:\n  repository: x.AzureCR.io/bdi\n  tag: 1.0.0-snapshot\n'
  check --needs-images bdi-asr "$P"
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-keycloak: values.yaml:2:"* ]]
  [[ "$output" == *"bdi-keycloak: values.yaml:3:"* ]]
}

@test "CTN's registry in any file of a package is a finding" {
  package bdi-asr 'imageTag: ""\n' templates/x.yaml '# image: cnclbdidashacr.azurecr.io/bdi/asr'
  check --needs-images bdi-asr "$P"
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-asr: templates/x.yaml:1:"*"azurecr.io"* ]]
}

@test "a SNAPSHOT inside a binary file of a package is a finding too" {
  mkdir -p "$BATS_TEST_TMPDIR/src/bdi-keycloak/files"
  printf 'bin\0ary 1.0.0-SNAPSHOT\n' >"$BATS_TEST_TMPDIR/src/bdi-keycloak/files/blob"
  tar -czf "$P/bdi-keycloak-1.3.0.tgz" -C "$BATS_TEST_TMPDIR/src" bdi-keycloak
  check --needs-images bdi-asr "$P"
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-keycloak: files/blob:1:"* ]]
}

@test "a finding quotes its line without control bytes and at most 200 characters of it" {
  mkdir -p "$BATS_TEST_TMPDIR/src/bdi-keycloak/files"
  { printf '\001\033[2J SNAPSHOT '; printf 'x%.0s' {1..500}; printf '\n'; } >"$BATS_TEST_TMPDIR/src/bdi-keycloak/files/blob"
  tar -czf "$P/bdi-keycloak-1.3.0.tgz" -C "$BATS_TEST_TMPDIR/src" bdi-keycloak
  check --needs-images bdi-asr "$P"
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-keycloak: files/blob:1:"* ]]
  [[ "$output" != *$'\001'* && "$output" != *$'\033'* ]]
  [[ "$output" != *"$(printf 'x%.0s' {1..200})"* ]]
}

@test "a chart that needs images but renders without any is a finding" {
  STUB_HELM_EXIT=0 STUB_HELM_STDERR='' check --needs-images bdi-asr "$P"
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-asr: renders with no image set"* ]]
}

@test "a chart that needs images and fails the render without naming the value to set is a finding" {
  STUB_HELM_STDERR='Error: something else broke' check --needs-images bdi-asr "$P"
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-asr: fails the render without naming the value to set: Error: something else broke"* ]]
}

@test "a render error that only mentions an image value, without asking to set it, is a finding" {
  STUB_HELM_STDERR='Error: template: x:1: nil pointer evaluating .Values.imageTags.api' check --needs-images bdi-asr "$P"
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-asr: fails the render without naming the value to set"* ]]
}

@test "an empty imageTag named by the render is enough" {
  STUB_HELM_STDERR='Error: imageTag is empty: set it' check --needs-images bdi-asr "$P"
  [ "$status" -eq 0 ]
}

@test "two packages of one chart are refused, naming the chart" {
  cp "$P/bdi-asr-1.3.0.tgz" "$P/bdi-asr-1.2.0.tgz"
  check --needs-images bdi-asr "$P"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"bdi-asr"*"more than one package"* ]]
  [ -z "$output" ]
}

@test "a chart named with --needs-images that has no package is refused" {
  check --needs-images bdi-other "$P"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"bdi-other"* ]]
  [ -z "$output" ]
}

@test "a directory without packages, or no directory, is refused" {
  mkdir "$BATS_TEST_TMPDIR/empty"
  check "$BATS_TEST_TMPDIR/empty"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"no chart package"* ]]
  check
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"usage"* ]]
}

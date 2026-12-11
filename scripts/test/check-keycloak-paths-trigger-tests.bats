#!/usr/bin/env bats
# check-keycloak-paths-trigger-tests.sh: a change to a Keycloak file an asr-service test reads
# must start asr-service-ci on push and pull_request, and a change to a file under a
# keycloak-readonly-start path must start that workflow. One fixture directory per finding kind;
# exit 2 when the check cannot evaluate. The drift tests keep the table in step with the test sources.
#
# Run: nix-shell -p bats yq-go --run 'bats scripts/test/'

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  CHECK="$REPO_ROOT/scripts/ci/check-keycloak-paths-trigger-tests.sh"
  FIXTURES="$BATS_TEST_DIRNAME/fixtures/check-keycloak-paths-trigger-tests"
  cd "$REPO_ROOT"
}

# run_fixture <fixture>: runs the check on the clean base workflows with the fixture's files laid over them.
run_fixture() {
  local dir="$BATS_TEST_TMPDIR/workflows"
  mkdir -p "$dir"
  cp "$FIXTURES"/clean-base/*.yml "$dir"
  cp "$FIXTURES/$1"/*.yml "$dir"
  run "$CHECK" "$dir"
  echo "$output"
}

@test "the repository's own workflows are clean, one ok line per row and event" {
  run "$CHECK"
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" != *FINDING* ]]
  rows=$(grep -c '^  [a-z-]*\.yml:' "$CHECK")
  [ "$(grep -c '^ok ' <<<"$output")" -eq $((rows * 2)) ]
  [ "$(grep -c '^ok .* push: ' <<<"$output")" -eq "$rows" ]
  [ "$(grep -c '^ok .* pull_request: ' <<<"$output")" -eq "$rows" ]
}

@test "the clean base fixture is clean" {
  run_fixture clean-base
  [ "$status" -eq 0 ]
}

@test "finding: a workflow without the path starts nothing on either event" {
  run_fixture path-missing
  [ "$status" -eq 1 ]
  [[ "$output" == *"FINDING asr-service-ci.yml push: scripts/keycloak/apply-asr-service-audience-mappers.sh starts nothing"* ]]
  [[ "$output" == *"FINDING asr-service-ci.yml pull_request: infrastructure/azure-cluster/keycloak/realms/asr-participant-realm.json starts nothing"* ]]
}

@test "finding: a later ! pattern excludes the sample" {
  run_fixture later-negation
  [ "$status" -eq 1 ]
  [[ "$output" == *"FINDING asr-service-ci.yml push: scripts/keycloak/remove-external-claims-scope.sh starts nothing"* ]]
  [[ "$output" == *"FINDING asr-service-ci.yml pull_request: scripts/keycloak/remove-external-claims-scope.sh starts nothing"* ]]
  [[ "$output" == *"ok asr-service-ci.yml push: infrastructure/azure-cluster/keycloak/realms/asr-participant-realm.json"* ]]
}

@test "finding: push branches that do not admit main" {
  run_fixture branches-not-main
  [ "$status" -eq 1 ]
  [[ "$output" == *"FINDING asr-service-ci.yml push: "* ]]
  [[ "$output" != *"FINDING asr-service-ci.yml pull_request: "* ]]
}

@test "exit 2: an on of a shape the check does not read" {
  run_fixture unreadable-on
  [ "$status" -eq 2 ]
  [[ "$output" == *"cannot evaluate"*"asr-service-ci.yml"* ]]
}

@test "exit 2: the workflows directory does not exist" {
  run "$CHECK" "$BATS_TEST_TMPDIR/absent"
  [ "$status" -eq 2 ]
}

@test "exit 2: a row's workflow file is missing" {
  mkdir -p "$BATS_TEST_TMPDIR/only-one"
  cp "$FIXTURES/clean-base/asr-service-ci.yml" "$BATS_TEST_TMPDIR/only-one"
  run "$CHECK" "$BATS_TEST_TMPDIR/only-one"
  [ "$status" -eq 2 ]
  [[ "$output" == *"no workflow file"*"keycloak-readonly-start.yml"* ]]
}

@test "exit 2: run outside the repository root, where the samples do not exist" {
  cd "$BATS_TEST_TMPDIR"
  run "$CHECK" "$FIXTURES/clean-base"
  [ "$status" -eq 2 ]
  [[ "$output" == *"does not exist"* ]]
}

@test "drift: every keycloak path the asr-service tests read has a table row" {
  run "$CHECK" --drift
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" != *DRIFT* ]]
  [[ "$output" == *"ok scripts/keycloak/remove-external-claims-scope.sh"* ]]
}

@test "drift: the paths only KeycloakVersionPinTest reads get no row and no finding" {
  run "$CHECK" --drift
  [ "$status" -eq 0 ]
  [[ "$output" != *deployment.yaml* ]]
  [[ "$output" != *master-users.yaml* ]]
  [[ "$output" != *"ok charts/bdi-keycloak"* ]]
}

@test "drift: a new read of a keycloak file with no table row is a finding" {
  run "$CHECK" --drift "$FIXTURES/drift-new-read"
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"DRIFT infrastructure/azure-cluster/keycloak/x.json: no table row"* ]]
}

@test "drift: a path built by concatenation with no matching row is a finding" {
  run "$CHECK" --drift "$FIXTURES/drift-concat"
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"DRIFT infrastructure/azure-cluster/envs/ + /keycloak/new.json: no table row"* ]]
}

@test "drift: a concatenated path the table covers is ok" {
  run "$CHECK" --drift
  [ "$status" -eq 0 ]
  [[ "$output" == *"ok infrastructure/azure-cluster/envs/ + /keycloak/realms/asr-admin-realm.json"* ]]
}

@test "drift: a push path of keycloak-readonly-start with no table row is a finding" {
  run "$CHECK" --drift asr-service/src/test "$FIXTURES/drift-workflow-path"
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"DRIFT keycloak-readonly-start.yml keycloak-new/**: no table row"* ]]
  [[ "$output" == *"ok keycloak-readonly-start.yml charts/bdi-keycloak/**"* ]]
  [[ "$output" != *"pom.xml"* ]]
}

@test "drift: exit 2 when the workflow file does not exist" {
  run "$CHECK" --drift asr-service/src/test "$BATS_TEST_TMPDIR/absent"
  [ "$status" -eq 2 ]
  [[ "$output" == *"no workflow file"* ]]
}

@test "drift: exit 2 when the test source directory does not exist" {
  run "$CHECK" --drift "$BATS_TEST_TMPDIR/absent"
  [ "$status" -eq 2 ]
}

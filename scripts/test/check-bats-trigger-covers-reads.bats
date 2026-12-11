#!/usr/bin/env bats
# scripts/ci/check-bats-trigger-covers-reads.sh: every repository file a bats test reads must start
# the bats workflow on a push to main and on a pull request. The fixtures hold a copy of the
# workflow from before the read of the readonly-start script was listed, the same workflow with
# one path dropped from pull_request only, bats sources that read an uncovered or a deploy path,
# and a workflow the matcher cannot read.
# The bats sources among the fixtures end in .fixture, so the derivation over the suites never reads them.
#
# Run: nix-shell -p bats yq-go --run 'bats scripts/test/'

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  CHECK="$REPO_ROOT/scripts/ci/check-bats-trigger-covers-reads.sh"
  FIXTURES="$BATS_TEST_DIRNAME/fixtures/check-bats-trigger-covers-reads"
  READONLY=charts/bdi-keycloak/test-readonly-start.sh
  cd "$REPO_ROOT"
}

@test "the repository's own workflow covers every read, on both events" {
  run "$CHECK"
  [ "$status" -eq 0 ]
  [ -n "$output" ]
  [[ "$output" == *"ok bats.yml push: $READONLY"* ]]
  [[ "$output" == *"ok bats.yml pull_request: $READONLY"* ]]
  [[ "$output" != *FINDING* ]]
}

@test "the workflow from before the change is red and names the readonly-start script" {
  run "$CHECK" --workflow "$FIXTURES/bats-before.yml"
  [ "$status" -eq 1 ]
  [ -n "$output" ]
  [[ "$output" == *"FINDING bats-before.yml push: $READONLY starts nothing"* ]]
  [[ "$output" == *"FINDING bats-before.yml pull_request: $READONLY starts nothing"* ]]
}

@test "a path missing from pull_request only is a finding naming the path and pull_request" {
  run "$CHECK" --workflow "$FIXTURES/bats-pull-request-missing.yml"
  [ "$status" -eq 1 ]
  [ -n "$output" ]
  [[ "$output" == *"FINDING bats-pull-request-missing.yml pull_request: $READONLY starts nothing"* ]]
  [[ "$output" == *"ok bats-pull-request-missing.yml push: $READONLY"* ]]
  [[ "$output" != *"FINDING bats-pull-request-missing.yml push"* ]]
}

@test "a read no list covers makes the check fail naming the path" {
  run "$CHECK" --bats "$FIXTURES/reads-uncovered.fixture"
  [ "$status" -eq 1 ]
  [ -n "$output" ]
  [[ "$output" == *"FINDING bats.yml push: bdi-core/docs/agents/pr-stacks.md starts nothing"* ]]
  [[ "$output" == *"FINDING bats.yml pull_request: bdi-core/docs/agents/pr-stacks.md starts nothing"* ]]
}

@test "a read under ctn-deploy is excluded and is no finding" {
  run "$CHECK" --bats "$FIXTURES/reads-deploy.fixture"
  [ "$status" -eq 0 ]
  [ -n "$output" ]
  [[ "$output" == *"excluded ctn-deploy/envs/dev/asr.values.yaml:"* ]]
  [[ "$output" == *"ok bats.yml pull_request: ctn-deploy/envs/dev/asr.values.yaml"* ]]
  [[ "$output" != *"ok bats.yml push: ctn-deploy"* ]]
  [[ "$output" != *FINDING* ]]
}

@test "a derivation that finds no read is exit 2 with the reason" {
  run "$CHECK" --bats "$FIXTURES/reads-nothing.fixture"
  [ "$status" -eq 2 ]
  [ -n "$output" ]
  [[ "$output" == *"the derivation matched nothing"* ]]
}

@test "a missing workflow file is exit 2 with the reason" {
  run "$CHECK" --workflow "$FIXTURES/does-not-exist.yml"
  [ "$status" -eq 2 ]
  [ -n "$output" ]
  [[ "$output" == *"no workflow file"* ]]
}

@test "a real bats path beside a missing one is exit 2 with the reason" {
  run "$CHECK" --bats scripts/test --bats "$FIXTURES/does-not-exist"
  [ "$status" -eq 2 ]
  [ -n "$output" ]
  [[ "$output" == *"no bats file or directory"* ]]
  [[ "$output" != *"ok bats.yml"* ]]
}

@test "a missing bats path is exit 2 with the reason" {
  run "$CHECK" --bats "$FIXTURES/does-not-exist"
  [ "$status" -eq 2 ]
  [ -n "$output" ]
  [[ "$output" == *"no bats file or directory"* ]]
}

@test "a bats source grep cannot read, beside a readable one, is exit 2 with the reason" {
  # The read error comes from a grep wrapper on PATH, so it happens for every user: a mode-000
  # file would not fail for root, which reads a file whatever its mode.
  dir="$BATS_TEST_TMPDIR/sources"
  bin="$BATS_TEST_TMPDIR/bin"
  mkdir -p "$dir" "$bin"
  cp "$FIXTURES/reads-deploy.fixture" "$dir/readable.bats"
  cp "$FIXTURES/reads-uncovered.fixture" "$dir/unreadable.bats"
  real_grep="$(command -v grep)"
  cat >"$bin/grep" <<STUB
#!/usr/bin/env bash
# Answers like grep does when one of its files cannot be read: the matches it found, the reason on
# stderr and status 2.
for a in "\$@"; do
  if [[ \$a == *unreadable.bats ]]; then
    "$real_grep" "\${@/\$a/}" 2>/dev/null
    echo "grep: \$a: Input/output error" >&2
    exit 2
  fi
done
exec "$real_grep" "\$@"
STUB
  chmod +x "$bin/grep"
  PATH="$bin:$PATH" run "$CHECK" --bats "$dir"
  [ "$status" -eq 2 ]
  [ -n "$output" ]
  [[ "$output" == *"cannot read a bats source"* ]]
  [[ "$output" == *"unreadable.bats: Input/output error"* ]]
  [[ "$output" != *"ok bats.yml"* ]]
}

@test "a workflow the matcher cannot read is exit 2 with the matcher's reason" {
  run "$CHECK" --workflow "$FIXTURES/bats-duplicate-key.yml"
  [ "$status" -eq 2 ]
  [ -n "$output" ]
  [[ "$output" == *"cannot evaluate"* ]]
  [[ "$output" == *"a map holds a duplicate key"* ]]
}

@test "the push list of the workflow admits no deploy directory" {
  run "$REPO_ROOT/scripts/check-deploy-dirs-trigger-nothing.sh" "$REPO_ROOT/.github/workflows"
  [ "$status" -eq 0 ]
  [ -n "$output" ]
  [[ "$output" == *"clean   $REPO_ROOT/.github/workflows/bats.yml"* ]]
}

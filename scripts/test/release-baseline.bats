#!/usr/bin/env bats
# scripts/release/release-baseline.sh: the revision an image ran before, read from the newest
# release commit that touches its values file. Every test builds a scratch repository of its own.
#
# Red runs of the revert tests (each mutation applied alone to the helper or to pin-release.sh, all three
# suites run; every test not named stayed green, and the unmutated tree is green at 111 of 111):
#   deleting the withdrawn skip from release_baseline: reds "a reverted release is no baseline" and
#     "a revert of the only release leaves no baseline" here, the release.bats revert test and the
#     tickets-since.bats base test. It leaves the two revert-of-revert tests, the non-release revert
#     test and the diverged test green, so they have mutations of their own:
#   moving the withdrawn check after the revert parse (the inner revert then withdraws the release
#     it re-instates): reds "a revert of a revert re-instates the release" here and the release.bats
#     revert-of-revert test.
#   a revert that withdraws every release commit (over-withdrawing): reds "a revert of a commit that
#     is no release changes nothing", plus the revert and revert-of-revert tests in all three suites.
#   classify_release_range answering rollback for every pair: reds the release.bats sibling-histories
#     test (the diverged one), and the tests that expect a ticket range.
#   removing the ancestor check from classify_release_range: reds only the rollback-by-pin test.
#
# Run: nix-shell -p bats jq yq-go python3 --run 'bats scripts/test/'

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  HELPER="$REPO_ROOT/scripts/release/release-baseline.sh"
  export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
  export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
  W="$BATS_TEST_TMPDIR/work"
  VALUES=envs/dev/asr.values.yaml
  git init -q -b main "$W"
  cd "$W"
  # shellcheck source=/dev/null
  source "$HELPER"
}

touch_values() { # subject [body]: one commit that changes the values file
  mkdir -p "$(dirname "$W/$VALUES")"
  echo "$RANDOM" >>"$W/$VALUES"
  git add -A
  if [[ -n "${2:-}" ]]; then
    git -c core.hooksPath=/dev/null commit -q -m "$1" -m "$2"
  else
    git -c core.hooksPath=/dev/null commit -q -m "$1"
  fi
}

block() { # image-repo revision
  printf '%s (asr.values.yaml imageDigests.api)\n  old:      sha256:1\n  new:      sha256:2\n  revision: %s\n' "$1" "$2"
}

@test "found on the newest commit touching the values file" {
  touch_values "chore: old release" "$(block bdi/asr aaaa111)"
  touch_values "chore: new release" "$(block bdi/asr bbbb222)"
  run release_baseline HEAD "$VALUES" bdi/asr
  [ "$status" -eq 0 ]
  [ "$output" = "$(git rev-parse HEAD) bbbb222" ]
}

@test "walks past a commit with no block for the image" {
  touch_values "chore: release" "$(block bdi/asr aaaa111)"
  release="$(git rev-parse HEAD)"
  touch_values "docs: hand edit"
  run release_baseline HEAD "$VALUES" bdi/asr
  [ "$status" -eq 0 ]
  [ "$output" = "$release aaaa111" ]
}

@test "walks past a commit whose only block is for another image" {
  touch_values "chore: release" "$(block bdi/asr aaaa111)"
  release="$(git rev-parse HEAD)"
  touch_values "chore: keycloak release" "$(block bdi/keycloak cccc333)"
  run release_baseline HEAD "$VALUES" bdi/asr
  [ "$status" -eq 0 ]
  [ "$output" = "$release aaaa111" ]
}

@test "reads the block of the asked image when a commit carries several" {
  touch_values "chore: release" "$(block bdi/keycloak cccc333)
$(block bdi/asr aaaa111)"
  run release_baseline HEAD "$VALUES" bdi/asr
  [ "$status" -eq 0 ]
  [ "$output" = "$(git rev-parse HEAD) aaaa111" ]
}

@test "prints nothing and succeeds when no commit carries a block" {
  touch_values "docs: hand edit"
  run release_baseline HEAD "$VALUES" bdi/asr
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "a -dirty suffix is returned verbatim" {
  touch_values "chore: release" "$(block bdi/asr aaaa111-dirty)"
  run release_baseline HEAD "$VALUES" bdi/asr
  [ "$status" -eq 0 ]
  [ "$output" = "$(git rev-parse HEAD) aaaa111-dirty" ]
}

revert_head() { git -c core.hooksPath=/dev/null revert --no-edit HEAD >/dev/null; }

@test "a reverted release is no baseline: the walk lands on the release the revert restored" {
  touch_values "chore: old release" "$(block bdi/asr aaaa111)"
  older="$(git rev-parse HEAD)"
  touch_values "chore: new release" "$(block bdi/asr bbbb222)"
  revert_head
  run release_baseline HEAD "$VALUES" bdi/asr
  [ "$status" -eq 0 ]
  [ "$output" = "$older aaaa111" ]
}

@test "a revert of a revert re-instates the release" {
  touch_values "chore: old release" "$(block bdi/asr aaaa111)"
  touch_values "chore: new release" "$(block bdi/asr bbbb222)"
  newer="$(git rev-parse HEAD)"
  revert_head
  revert_head
  run release_baseline HEAD "$VALUES" bdi/asr
  [ "$status" -eq 0 ]
  [ "$output" = "$newer bbbb222" ]
}

@test "a revert of a commit that is no release changes nothing" {
  touch_values "chore: release" "$(block bdi/asr aaaa111)"
  release="$(git rev-parse HEAD)"
  touch_values "docs: hand edit"
  revert_head
  run release_baseline HEAD "$VALUES" bdi/asr
  [ "$status" -eq 0 ]
  [ "$output" = "$release aaaa111" ]
}

@test "a revert of the only release leaves no baseline" {
  touch_values "chore: release" "$(block bdi/asr aaaa111)"
  revert_head
  run release_baseline HEAD "$VALUES" bdi/asr
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "the values path is read from the repository root, whatever the working directory" {
  touch_values "chore: release" "$(block bdi/asr aaaa111)"
  mkdir -p "$W/some/sub"
  cd "$W/some/sub"
  run release_baseline HEAD "$VALUES" bdi/asr
  [ "$status" -eq 0 ]
  [ "$output" = "$(git rev-parse HEAD) aaaa111" ]
}

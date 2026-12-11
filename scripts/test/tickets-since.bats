#!/usr/bin/env bats
# The preview-test-notes skill's tickets-since.sh: which BASE it picks when none is given. The
# release commit for an environment names the backend build's revision; a later commit to the same
# values file without that block (a hand edit, a Keycloak-only release does not touch the file)
# must not hide it. Runs against a local bare repository standing in for origin.
#
# Run: nix-shell -p bats jq yq-go python3 --run 'bats scripts/test/'

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRIPT="$REPO_ROOT/.claude/skills/preview-test-notes/scripts/tickets-since.sh"
  export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
  export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
  ORIGIN="$BATS_TEST_TMPDIR/origin.git"
  W="$BATS_TEST_TMPDIR/work"
  git init -q --bare -b main "$ORIGIN"
  git init -q -b main "$W"
  git -C "$W" remote add origin "$ORIGIN"
  mkdir -p "$W/ctn-deploy/envs/dev"
  cp "$REPO_ROOT/ctn-deploy/envs/dev/asr.values.yaml" "$W/ctn-deploy/envs/dev/"
  commit "chore(COMP-1): seed"
  git -C "$W" tag -a dev/20261101T000000Z -m "old deploy tag"
}

commit() { # subject [body]
  git -C "$W" add -A
  if [[ -n "${2:-}" ]]; then
    git -C "$W" -c core.hooksPath=/dev/null commit -q --allow-empty -m "$1" -m "$2"
  else
    git -C "$W" -c core.hooksPath=/dev/null commit -q --allow-empty -m "$1"
  fi
}

push() { git -C "$W" push -q origin main --tags; }

@test "BASE is the backend revision of the newest release commit, past a later hand edit of the file" {
  echo "f1" >"$W/f1"; commit "feat(COMP-11): built and released"
  built="$(git -C "$W" rev-parse HEAD)"
  sed -i.bak "s/^  api: .*/  api: sha256:$(printf '%064d' 5)/" "$W/ctn-deploy/envs/dev/asr.values.yaml"
  rm "$W/ctn-deploy/envs/dev/asr.values.yaml.bak"
  commit "chore(COMP-2313): release dev api@000000000000" "Pin new image digests for dev.

bdi/asr (asr.values.yaml imageDigests.api)
  old:      sha256:1
  new:      sha256:5
  source:   tag 1.0.0-SNAPSHOT-dev
  revision: $built-dirty"
  echo "# hand edit" >>"$W/ctn-deploy/envs/dev/asr.values.yaml"
  commit "docs(COMP-12): comment in the values file"
  echo "f2" >"$W/f2"; commit "feat(COMP-13): not yet released"
  push
  cd "$W"
  run env ENV=dev "$SCRIPT"
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"base: $built (bdi/asr revision in release commit "*"release dev api@"* ]]
  [[ "$output" == *"dirty build"* ]]
  [[ "$output" == *"range: $built"* ]]
  [[ "$output" == *"COMP-13"* ]]
  [[ "$output" != *"COMP-11 "* ]]
}

@test "with no release commit it says so before using the newest ENV/* tag" {
  echo "f1" >"$W/f1"; commit "feat(COMP-11): after the tag"
  push
  cd "$W"
  run env ENV=dev "$SCRIPT"
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"base: dev/20261101T000000Z (newest dev/* tag: no release commit on origin/main names a bdi/asr revision for dev)"* ]]
}

@test "a BASE given on the command line is used and named as given" {
  seed="$(git -C "$W" rev-parse HEAD)"
  echo "f1" >"$W/f1"; commit "feat(COMP-11): after the seed"
  push
  cd "$W"
  run env ENV=dev "$SCRIPT" "$seed"
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"base: $seed (given)"* ]]
}

@test "after a git revert of the newest release commit, BASE is the revision the revert restored" {
  echo "f1" >"$W/f1"; commit "feat(COMP-11): first build"
  first="$(git -C "$W" rev-parse HEAD)"
  echo "f2" >"$W/f2"; commit "feat(COMP-12): second build"
  second="$(git -C "$W" rev-parse HEAD)"
  local n=0 rev
  for rev in "$first" "$second"; do
    n=$((n + 1))
    sed -i.bak "s/^  api: .*/  api: sha256:$(printf '%064d' "$n")/" "$W/ctn-deploy/envs/dev/asr.values.yaml"
    rm "$W/ctn-deploy/envs/dev/asr.values.yaml.bak"
    commit "chore(COMP-2313): release dev api@$n" "Pin new image digests for dev.

bdi/asr (asr.values.yaml imageDigests.api)
  old:      sha256:0
  new:      sha256:$n
  revision: $rev"
  done
  git -C "$W" -c core.hooksPath=/dev/null revert --no-edit HEAD >/dev/null
  echo "f3" >"$W/f3"; commit "feat(COMP-13): not yet released"
  push
  cd "$W"
  run env ENV=dev "$SCRIPT"
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"base: $first (bdi/asr revision in release commit "* ]]
  [[ "$output" == *"range: $first"* ]]
  [[ "$output" == *"COMP-12"* ]]
  [[ "$output" == *"COMP-13"* ]]
}

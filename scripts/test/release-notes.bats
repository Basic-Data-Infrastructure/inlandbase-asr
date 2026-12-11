#!/usr/bin/env bats
# scripts/release/release-notes.sh: the notes of one version, from git alone. Every test builds a
# fixture repository of its own; nothing here reaches a network.
# Ticket keys are built from the prefix in K, so no key literal sits in this file.
#
# Run: nix-shell -p bats jq yq-go python3 --run 'bats scripts/test/'

K=COMP
key() { echo "$K-$1"; }

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  NOTES="$REPO_ROOT/scripts/release/release-notes.sh"
  export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
  export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
  W="$BATS_TEST_TMPDIR/work"
  git init -q -b main "$W"
  echo seed >"$W/seed"
  commit "chore: seed"
  BASE="$(git -C "$W" rev-parse HEAD)"
  cd "$W"
}

commit() { # subject [body]
  git -C "$W" add -A
  if [[ -n "${2:-}" ]]; then
    git -C "$W" -c core.hooksPath=/dev/null commit -q --allow-empty -m "$1" -m "$2"
  else
    git -C "$W" -c core.hooksPath=/dev/null commit -q --allow-empty -m "$1"
  fi
}

change() { # file subject [body]: one commit that changes <file>
  mkdir -p "$(dirname "$W/$1")"
  echo "$RANDOM $2" >>"$W/$1"
  commit "$2" "${3:-}"
}

# The keys the notes list, after the heading line.
keys_of() { sed 1d <<<"$1"; }

@test "the heading names the version and the built commit; the keys are unique, numeric, from subjects only" {
  change a.txt "feat($(key 12)): twelve"
  change b.txt "fix($(key 3)): three"
  change c.txt "feat($(key 12); $(key 100)): twelve again, and a hundred"
  change d.txt "docs: no key" "Body naming $(key 7), which a subject does not"
  head="$(git rev-parse HEAD)"
  run "$NOTES" "$BASE" HEAD 0.9.0
  echo "$output"
  [ "$status" -eq 0 ]
  [ "${lines[0]}" = "v0.9.0 ($(git rev-parse --short "$head"))" ]
  [ "$(keys_of "$output")" = "$(printf '%s\n' "$(key 3)" "$(key 12)" "$(key 100)")" ]
}

@test "the second parent of a history-only merge is left out; a merge that brings content is not" {
  git switch -q -c squashed
  change s.txt "feat($(key 50)): squashed before"
  git switch -q main
  # The branch's content landed on main as one squashed commit of its own.
  git show squashed:s.txt >s.txt
  commit "feat($(key 51)): the squash"
  # Then the branch is merged for real: the tree stays main's, only history comes in.
  git -c core.hooksPath=/dev/null merge -q --no-ff -s ours -m "Merge branch squashed" squashed
  [ "$(git rev-parse 'HEAD^{tree}')" = "$(git rev-parse 'HEAD^1^{tree}')" ]
  git switch -q -c real
  change r.txt "feat($(key 52)): real work"
  git switch -q main
  git -c core.hooksPath=/dev/null merge -q --no-ff -m "Merge branch real" real
  run "$NOTES" "$BASE" HEAD 0.9.1
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(keys_of "$output")" = "$(printf '%s\n' "$(key 51)" "$(key 52)")" ]
}

@test "a commit that changes only files under ctn-deploy/ is left out; one that also changes another file is not" {
  change ctn-deploy/envs/dev/asr.values.yaml "chore($(key 60)): release dev api@0000"
  change ctn-deploy/envs/tst/keycloak.values.yaml "chore($(key 60)): release tst keycloak@0000"
  mkdir -p ctn-deploy/envs/acc
  echo x >>ctn-deploy/envs/acc/asr.values.yaml
  echo x >>other.txt
  commit "feat($(key 61)): a deploy file and another"
  change app.txt "feat($(key 62)): app"
  run "$NOTES" "$BASE" HEAD 1.0.0
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(keys_of "$output")" = "$(printf '%s\n' "$(key 61)" "$(key 62)")" ]
}

@test "an empty range gives the heading and no keys" {
  change a.txt "feat($(key 12)): before the range"
  run "$NOTES" HEAD HEAD 0.9.2
  echo "$output"
  [ "$status" -eq 0 ]
  [ "${#lines[@]}" -eq 1 ]
  [ "${lines[0]}" = "v0.9.2 ($(git rev-parse --short HEAD))" ]
}

@test "without a version only the keys are printed: no heading, same keys as the three-argument form" {
  change a.txt "feat($(key 12)): twelve"
  change b.txt "fix($(key 3)): three"
  run "$NOTES" "$BASE" HEAD
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n' "$(key 3)" "$(key 12)")" ]
  full="$("$NOTES" "$BASE" HEAD 0.9.0)"
  [ "$(keys_of "$full")" = "$output" ]
}

@test "without a version the merge, history-only-merge and ctn-deploy-only rules still hold" {
  git switch -q -c squashed
  change s.txt "feat($(key 50)): squashed before"
  git switch -q main
  git show squashed:s.txt >s.txt
  commit "feat($(key 51)): the squash"
  git -c core.hooksPath=/dev/null merge -q --no-ff -s ours -m "Merge branch squashed $(key 70)" squashed
  change ctn-deploy/envs/dev/asr.values.yaml "chore($(key 60)): release dev"
  git switch -q -c real
  change r.txt "feat($(key 52)): real work"
  git switch -q main
  git -c core.hooksPath=/dev/null merge -q --no-ff -m "Merge branch real $(key 71)" real
  run "$NOTES" "$BASE" HEAD
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n' "$(key 51)" "$(key 52)")" ]
}

@test "without a version an empty range prints nothing" {
  run "$NOTES" HEAD HEAD
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "a malformed version, a commit-ish that names nothing, or a single argument is a usage error" {
  run "$NOTES" "$BASE" HEAD v0.9.0
  [ "$status" -eq 2 ]
  [[ "$output" == *"MAJOR.MINOR.PATCH"* ]]
  run "$NOTES" no-such-ref HEAD 0.9.0
  [ "$status" -eq 2 ]
  [[ "$output" == *"no-such-ref names no commit"* ]]
  run "$NOTES" "$BASE"
  [ "$status" -eq 2 ]
  [[ "$output" == *"Usage:"* ]]
}

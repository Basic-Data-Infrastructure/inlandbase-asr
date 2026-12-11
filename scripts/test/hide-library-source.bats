#!/usr/bin/env bats
# scripts/publish/hide-library-source.sh against a fixture checkout: the consumer build hides the
# portal library source before the portal steps, so a test that still reads it fails there, and puts
# it back afterwards. Hiding must take every named directory or none, and restoring must never
# overwrite anything.
#
# Run: nix-shell -p bats --run 'bats scripts/test/hide-library-source.bats'

bats_require_minimum_version 1.5.0

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRIPT="$REPO_ROOT/scripts/publish/hide-library-source.sh"
  ROOT="$BATS_TEST_TMPDIR/checkout"
  STASH="$BATS_TEST_TMPDIR/hidden"
  for dir in portal-shared portal-admin asr-service; do
    mkdir -p "$ROOT/$dir/src"
    echo "$dir" >"$ROOT/$dir/src/file.txt"
  done
}

@test "hides each named directory from the checkout and keeps its content" {
  run "$SCRIPT" hide "$ROOT" "$STASH" portal-shared portal-admin
  [ "$status" -eq 0 ] || { echo "$output"; false; }
  [ ! -e "$ROOT/portal-shared" ]
  [ ! -e "$ROOT/portal-admin" ]
  [ "$(cat "$STASH/portal-shared/src/file.txt")" = portal-shared ]
  [ "$(cat "$ROOT/asr-service/src/file.txt")" = asr-service ]
}

@test "restores every hidden directory to where it was" {
  "$SCRIPT" hide "$ROOT" "$STASH" portal-shared portal-admin
  run "$SCRIPT" restore "$ROOT" "$STASH"
  [ "$status" -eq 0 ] || { echo "$output"; false; }
  [ "$(cat "$ROOT/portal-shared/src/file.txt")" = portal-shared ]
  [ "$(cat "$ROOT/portal-admin/src/file.txt")" = portal-admin ]
  [ -z "$(ls -A "$STASH")" ]
}

@test "restore with nothing hidden changes nothing" {
  run "$SCRIPT" restore "$ROOT" "$STASH"
  [ "$status" -eq 0 ] || { echo "$output"; false; }
  [ -d "$ROOT/portal-shared" ]
}

@test "refuses a directory the checkout does not have, and hides none" {
  run "$SCRIPT" hide "$ROOT" "$STASH" portal-shared portal-gone
  [ "$status" -ne 0 ]
  [[ "$output" == *portal-gone* ]]
  [ -d "$ROOT/portal-shared" ]
}

@test "refuses when the stash already holds a directory of that name, and hides none" {
  mkdir -p "$STASH/portal-admin"
  run "$SCRIPT" hide "$ROOT" "$STASH" portal-shared portal-admin
  [ "$status" -ne 0 ]
  [[ "$output" == *portal-admin* ]]
  [ -d "$ROOT/portal-shared" ]
  [ -d "$ROOT/portal-admin" ]
}

@test "refuses an empty directory name, which would name the whole checkout" {
  run "$SCRIPT" hide "$ROOT" "$STASH" portal-shared ""
  [ "$status" -ne 0 ]
  [ -d "$ROOT/portal-shared" ]
  [ -d "$ROOT/asr-service" ]
  [ ! -e "$STASH" ]
}

@test "restore never overwrites a directory that is back in the checkout" {
  "$SCRIPT" hide "$ROOT" "$STASH" portal-shared
  mkdir -p "$ROOT/portal-shared"
  run "$SCRIPT" restore "$ROOT" "$STASH"
  [ "$status" -ne 0 ]
  [[ "$output" == *portal-shared* ]]
  [ "$(cat "$STASH/portal-shared/src/file.txt")" = portal-shared ]
}

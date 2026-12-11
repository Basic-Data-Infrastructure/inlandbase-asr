#!/usr/bin/env bats
# The two scripts behind the reusable npm publish workflow, against fixture packages:
#   scripts/publish/npm-prepare.sh       stamps the version to publish into each package.json, pins
#                                        every @basic-data-infrastructure dependency to that same version, and names
#                                        the publishing repository;
#   scripts/publish/check-npm-tarballs.sh inspects the packed tarballs before anything is published.
#
# Run: nix-shell -p bats jq --run 'bats scripts/test/npm-publish.bats'

bats_require_minimum_version 1.5.0

load hermetic-stubs

setup() {
  hermetic_bash_at_least_4_1 "${BASH_VERSINFO[0]}" "${BASH_VERSINFO[1]}"
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  PREPARE="$REPO_ROOT/scripts/publish/npm-prepare.sh"
  CHECK="$REPO_ROOT/scripts/publish/check-npm-tarballs.sh"
  W="$BATS_TEST_TMPDIR/work"
  T="$BATS_TEST_TMPDIR/tarballs"
  mkdir -p "$W" "$T"
}

# The three packages as the repository holds them: core-ui, and two portals that peer-depend on it.
fixture_packages() {
  mkdir -p "$W/shared" "$W/admin" "$W/participant"
  cat >"$W/shared/package.json" <<'EOF'
{ "name": "@basic-data-infrastructure/core-ui", "version": "1.0.0-SNAPSHOT", "files": ["src"],
  "peerDependencies": { "vue": "^3.5.13" }, "devDependencies": { "openapi-typescript": "^7.13.0" } }
EOF
  for p in admin participant; do
    cat >"$W/$p/package.json" <<EOF
{ "name": "@basic-data-infrastructure/$p-portal", "version": "1.0.0-SNAPSHOT", "files": ["src"],
  "peerDependencies": { "@basic-data-infrastructure/core-ui": "1.0.0-SNAPSHOT", "vue": "^3.5.13" } }
EOF
  done
}

prepare() { # version repository dir...
  run --separate-stderr "$PREPARE" --version "$1" --repository "$2" "${@:3}"
}

field() { # dir jq-filter
  jq -r "$2" "$W/$1/package.json"
}

# A tarball as `npm pack` writes it: everything under package/. With "types" core-ui carries its
# generated API types.
tarball() { # name version [peer-version-of-core-ui|-] [types] [repository]
  local name="$1" version="$2" peer="${3:--}" types="${4:-}" repo="${5-git+https://github.com/Basic-Data-Infrastructure/bdi-core.git}"
  local dir="$BATS_TEST_TMPDIR/pack-${name##*/}" peers='{"vue":"^3.5.13"}'
  rm -rf "$dir"
  mkdir -p "$dir/package/src/data"
  if [[ "$peer" != - ]]; then peers="{\"vue\":\"^3.5.13\",\"@basic-data-infrastructure/core-ui\":\"$peer\"}"; fi
  jq -n --arg n "$name" --arg v "$version" --arg r "$repo" --argjson p "$peers" \
    '{name:$n, version:$v, repository:{type:"git", url:$r}, peerDependencies:$p}' >"$dir/package/package.json"
  echo "export {}" >"$dir/package/src/index.ts"
  if [[ "$types" == types ]]; then echo "export interface paths {}" >"$dir/package/src/data/api-types.gen.d.ts"; fi
  local file="${name#@}"
  tar -czf "$T/${file//\//-}-$version.tgz" -C "$dir" package
}

good_tarballs() { # version
  tarball @basic-data-infrastructure/core-ui "$1" - types
  tarball @basic-data-infrastructure/admin-portal "$1" "$1"
  tarball @basic-data-infrastructure/participant-portal "$1" "$1"
}

check() { # version
  run --separate-stderr "$CHECK" "$T" "$1"
}

# --- npm-prepare.sh --------------------------------------------------------------------------------

@test "prepare stamps the version into every package" {
  fixture_packages
  prepare 1.3.0 Basic-Data-Infrastructure/bdi-core "$W/shared" "$W/admin" "$W/participant"
  [ "$status" -eq 0 ]
  [ "$(field shared .version)" = 1.3.0 ]
  [ "$(field admin .version)" = 1.3.0 ]
  [ "$(field participant .version)" = 1.3.0 ]
}

@test "prepare pins the portals' dependency on core-ui to the version published with it" {
  fixture_packages
  prepare 1.3.0 Basic-Data-Infrastructure/bdi-core "$W/shared" "$W/admin" "$W/participant"
  [ "$(field admin '.peerDependencies["@basic-data-infrastructure/core-ui"]')" = 1.3.0 ]
  [ "$(field participant '.peerDependencies["@basic-data-infrastructure/core-ui"]')" = 1.3.0 ]
}

@test "prepare pins a @basic-data-infrastructure dependency in every dependency section, and leaves the others alone" {
  fixture_packages
  jq '.dependencies = {"@basic-data-infrastructure/core-ui": "file:../shared", "pinia": "^3.0.1"}
      | .devDependencies = {"@basic-data-infrastructure/core-ui": "1.0.0-SNAPSHOT"}
      | .optionalDependencies = {"@basic-data-infrastructure/core-ui": "1.0.0-SNAPSHOT"}' \
    "$W/admin/package.json" >"$W/admin/p.json" && mv "$W/admin/p.json" "$W/admin/package.json"
  prepare 1.3.0 Basic-Data-Infrastructure/bdi-core "$W/admin"
  [ "$status" -eq 0 ]
  [ "$(field admin '.dependencies["@basic-data-infrastructure/core-ui"]')" = 1.3.0 ]
  [ "$(field admin '.devDependencies["@basic-data-infrastructure/core-ui"]')" = 1.3.0 ]
  [ "$(field admin '.optionalDependencies["@basic-data-infrastructure/core-ui"]')" = 1.3.0 ]
  [ "$(field admin '.dependencies.pinia')" = "^3.0.1" ]
  [ "$(field admin '.peerDependencies.vue')" = "^3.5.13" ]
}

@test "prepare names the publishing repository, so GitHub links the package to it" {
  fixture_packages
  prepare 1.3.0 Basic-Data-Infrastructure/bdi-core "$W/shared"
  [ "$(field shared .repository.type)" = git ]
  [ "$(field shared .repository.url)" = "git+https://github.com/Basic-Data-Infrastructure/bdi-core.git" ]
}

@test "prepare refuses any version but a plain x.y.z, and changes nothing" {
  # Only numbers and dots are published (TDR-CORE-0092): no prerelease part, build metadata or SNAPSHOT.
  local version
  fixture_packages
  for version in 1.3.0+5 1.3.0-SNAPSHOT 1.3.0-rc.1 1.3.0-alpha.4.g0123456789ab 1.3.0.4 v1.3.0; do
    prepare "$version" Basic-Data-Infrastructure/bdi-core "$W/shared"
    [ "$status" -eq 2 ]
    [[ "$stderr" == *"--version"* ]]
  done
  [ "$(field shared .version)" = 1.0.0-SNAPSHOT ]
}

@test "prepare refuses a repository that is not owner/name" {
  fixture_packages
  prepare 1.3.0 bdi-core "$W/shared"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"--repository"* ]]
}

@test "prepare refuses a folder without a package.json, before changing any package" {
  fixture_packages
  prepare 1.3.0 Basic-Data-Infrastructure/bdi-core "$W/shared" "$W/absent"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"absent"* ]]
  [ "$(field shared .version)" = 1.0.0-SNAPSHOT ]
}

@test "prepare refuses a package outside the @basic-data-infrastructure scope" {
  fixture_packages
  jq '.name = "core-ui"' "$W/shared/package.json" >"$W/shared/p.json" && mv "$W/shared/p.json" "$W/shared/package.json"
  prepare 1.3.0 Basic-Data-Infrastructure/bdi-core "$W/shared"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"@basic-data-infrastructure"* ]]
}

@test "prepare without packages is refused" {
  prepare 1.3.0 Basic-Data-Infrastructure/bdi-core
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"usage"* ]]
}

# --- check-npm-tarballs.sh -------------------------------------------------------------------------

@test "check passes three packages at one version, pinned to each other, with core-ui's types" {
  good_tarballs 1.3.0
  check 1.3.0
  [ "$status" -eq 0 ]
  [[ "$output" == *"OK"* ]]
}

@test "check reports a package at another version" {
  good_tarballs 1.3.0
  tarball @basic-data-infrastructure/admin-portal 1.2.9 1.3.0
  rm "$T/bdinetwork-admin-portal-1.3.0.tgz"
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"@basic-data-infrastructure/admin-portal"*"1.2.9"* ]]
}

@test "check reports a portal still pinned to a SNAPSHOT of core-ui" {
  good_tarballs 1.3.0
  tarball @basic-data-infrastructure/participant-portal 1.3.0 1.0.0-SNAPSHOT
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"@basic-data-infrastructure/participant-portal"*"@basic-data-infrastructure/core-ui"*"1.0.0-SNAPSHOT"* ]]
}

@test "check reports a file: dependency" {
  good_tarballs 1.3.0
  tarball @basic-data-infrastructure/admin-portal 1.3.0 "file:../../../../bdi-core/portal-shared"
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"@basic-data-infrastructure/admin-portal"*"file:"* ]]
}

@test "check reports core-ui without its generated API types" {
  good_tarballs 1.3.0
  tarball @basic-data-infrastructure/core-ui 1.3.0
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"@basic-data-infrastructure/core-ui"*"api-types.gen.d.ts"* ]]
}

@test "check finds core-ui's types in a package large enough that listing it outlasts the search" {
  good_tarballs 1.3.0
  local dir="$BATS_TEST_TMPDIR/pack-big"
  mkdir -p "$dir/package/src/data" "$dir/package/src/more"
  tar -xzf "$T/bdinetwork-core-ui-1.3.0.tgz" -C "$dir"
  for i in $(seq 1 3000); do echo "export const v$i = $i" >"$dir/package/src/more/file-$i.ts"; done
  tar -czf "$T/bdinetwork-core-ui-1.3.0.tgz" -C "$dir" package/package.json package/src/data package/src/index.ts package/src/more
  check 1.3.0
  [ "$status" -eq 0 ]
}

@test "check reports a package outside the @basic-data-infrastructure scope" {
  good_tarballs 1.3.0
  tarball core-ui 1.3.0 - types
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"core-ui"*"@basic-data-infrastructure"* ]]
}

@test "check reports a package that names no repository" {
  good_tarballs 1.3.0
  tarball @basic-data-infrastructure/admin-portal 1.3.0 1.3.0 "" ""
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"@basic-data-infrastructure/admin-portal"*"repository"* ]]
}

@test "check accepts a repository given as a string, as npm allows" {
  good_tarballs 1.3.0
  local dir="$BATS_TEST_TMPDIR/pack-admin-portal"
  jq '.repository = "github:Basic-Data-Infrastructure/bdi-core"' "$dir/package/package.json" >"$dir/p.json"
  mv "$dir/p.json" "$dir/package/package.json"
  tar -czf "$T/bdinetwork-admin-portal-1.3.0.tgz" -C "$dir" package
  check 1.3.0
  [ "$status" -eq 0 ]
  [[ "$output" == *"OK"* ]]
}

@test "check reports a dry run that packed no core-ui" {
  tarball @basic-data-infrastructure/admin-portal 1.3.0 1.3.0
  tarball @basic-data-infrastructure/participant-portal 1.3.0 1.3.0
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"@basic-data-infrastructure/core-ui"* ]]
}

@test "check reports two core-ui tarballs" {
  good_tarballs 1.3.0
  cp "$T/bdinetwork-core-ui-1.3.0.tgz" "$T/bdinetwork-core-ui-copy-1.3.0.tgz"
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"@basic-data-infrastructure/core-ui"*"2"* ]]
}

@test "check reports every finding, not only the first" {
  tarball @basic-data-infrastructure/core-ui 1.3.0
  tarball @basic-data-infrastructure/admin-portal 1.3.0 1.0.0-SNAPSHOT
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"api-types.gen.d.ts"* ]]
  [[ "$output" == *"1.0.0-SNAPSHOT"* ]]
}

@test "check cannot evaluate a folder without tarballs" {
  check 1.3.0
  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [[ "$stderr" == *"no tarball"* ]]
}

@test "check cannot evaluate a tarball whose package.json is not JSON" {
  good_tarballs 1.3.0
  local dir="$BATS_TEST_TMPDIR/pack-admin-portal"
  echo '{ "name": ' >"$dir/package/package.json"
  tar -czf "$T/bdinetwork-admin-portal-1.3.0.tgz" -C "$dir" package
  check 1.3.0
  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [[ "$stderr" == *"bdinetwork-admin-portal-1.3.0.tgz"* ]]
}

@test "check cannot evaluate without a version" {
  run --separate-stderr "$CHECK" "$T"
  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [[ "$stderr" == *"usage"* ]]
}

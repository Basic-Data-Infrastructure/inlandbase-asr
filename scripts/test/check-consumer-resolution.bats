#!/usr/bin/env bats
# scripts/publish/check-consumer-resolution.sh against fixture local repositories and portal
# workspaces: after the consumer build, every BDI library must have come from the dry-run publish
# output, and a library from a reactor build, an install, another repository, a file: path or a
# symlink must be reported.
#
# Run: nix-shell -p bats jq --run 'bats scripts/test/check-consumer-resolution.bats'

bats_require_minimum_version 1.5.0

load hermetic-stubs

V=0.1.0
R=http://localhost:4873/

setup() {
  hermetic_bash_at_least_4_1 "${BASH_VERSINFO[0]}" "${BASH_VERSINFO[1]}"
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRIPT="$REPO_ROOT/scripts/publish/check-consumer-resolution.sh"
  M2="$BATS_TEST_TMPDIR/m2"
  WEB="$BATS_TEST_TMPDIR/webui"
}

artifact() { # artifactId version repository-id(empty: installed)
  local dir="$M2/org/bdinetwork/$1/$2"
  mkdir -p "$dir"
  : >"$dir/$1-$2.pom"
  : >"$dir/$1-$2.jar"
  printf '#NOTE: This is a Maven Resolver internal implementation file\n%s>%s=\n%s>%s=\n' \
    "$1-$2.pom" "$3" "$1-$2.jar" "$3" >"$dir/_remote.repositories"
}

portal() { # writes a webui whose @basic-data-infrastructure packages all came from the registry at $V
  mkdir -p "$WEB/node_modules/@basic-data-infrastructure/core-ui" "$WEB/node_modules/@basic-data-infrastructure/admin-portal"
  printf '{"version":"%s"}' "$V" >"$WEB/node_modules/@basic-data-infrastructure/core-ui/package.json"
  printf '{"version":"%s"}' "$V" >"$WEB/node_modules/@basic-data-infrastructure/admin-portal/package.json"
  cat >"$WEB/package.json" <<EOF
{"name":"w","dependencies":{"@basic-data-infrastructure/core-ui":"$V","@basic-data-infrastructure/admin-portal":"$V","vue":"^3.5.0"}}
EOF
  cat >"$WEB/package-lock.json" <<EOF
{"packages":{
  "":{"name":"w"},
  "node_modules/@basic-data-infrastructure/core-ui":{"version":"$V","resolved":"${R}@basic-data-infrastructure/core-ui/-/core-ui-$V.tgz"},
  "node_modules/@basic-data-infrastructure/admin-portal":{"version":"$V","resolved":"${R}@basic-data-infrastructure/admin-portal/-/admin-portal-$V.tgz"},
  "node_modules/vue":{"version":"3.5.1","resolved":"https://registry.npmjs.org/vue/-/vue-3.5.1.tgz"}
}}
EOF
}

lock() { # jq filter applied to package-lock.json
  jq "$1" "$WEB/package-lock.json" >"$WEB/lock.tmp" && mv "$WEB/lock.tmp" "$WEB/package-lock.json"
}

@test "maven: artifacts all downloaded from the dry-run repository pass" {
  artifact bdi-core-runtime "$V" dry-run
  artifact bdi-core-spi "$V" dry-run
  run --separate-stderr "$SCRIPT" maven "$M2" "$V"
  [ "$status" -eq 0 ]
  [[ "$output" == *"every BDI library came from the dry run"* ]]
}

@test "maven: an installed or reactor artifact is reported" {
  artifact bdi-core-runtime "$V" dry-run
  artifact bdi-core-spi "$V" ""
  run --separate-stderr "$SCRIPT" maven "$M2" "$V"
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-core-spi-$V.jar was not downloaded from the dry-run repository (installed or reactor)"* ]]
  [[ "$output" != *"bdi-core-runtime"* ]]
}

@test "maven: an artifact from another repository is reported with that repository" {
  artifact bdi-core-runtime "$V" github
  run --separate-stderr "$SCRIPT" maven "$M2" "$V"
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-core-runtime-$V.pom was not downloaded from the dry-run repository (github)"* ]]
}

@test "maven: an artifact without a _remote.repositories record is reported" {
  artifact bdi-core-runtime "$V" dry-run
  rm "$M2/org/bdinetwork/bdi-core-runtime/$V/_remote.repositories"
  run --separate-stderr "$SCRIPT" maven "$M2" "$V"
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-core-runtime-$V.jar was not downloaded from the dry-run repository (no _remote.repositories record)"* ]]
}

@test "maven: an artifact at another version is reported" {
  artifact bdi-core-runtime 1.0.0-SNAPSHOT dry-run
  run --separate-stderr "$SCRIPT" maven "$M2" "$V"
  [ "$status" -eq 1 ]
  [[ "$output" == *"is not at version $V"* ]]
}

@test "maven: a build that used no BDI library at all is reported" {
  mkdir -p "$M2/org/other"
  run --separate-stderr "$SCRIPT" maven "$M2" "$V"
  [ "$status" -eq 1 ]
  [[ "$output" == *"no org.bdinetwork artifact"* ]]
}

@test "npm: packages pinned, locked and installed from the registry pass" {
  portal
  run --separate-stderr "$SCRIPT" npm "$WEB" "$V" "$R"
  [ "$status" -eq 0 ]
  [[ "$output" == *"every BDI library came from the dry run"* ]]
}

@test "npm: a registry URL without its trailing slash is the same registry" {
  portal
  run --separate-stderr "$SCRIPT" npm "$WEB" "$V" "${R%/}"
  [ "$status" -eq 0 ]
}

@test "npm: a file: dependency left in package.json is reported" {
  portal
  jq '.dependencies["@basic-data-infrastructure/core-ui"] = "file:../../../../bdi-core/portal-shared"' "$WEB/package.json" >"$WEB/p" && mv "$WEB/p" "$WEB/package.json"
  run --separate-stderr "$SCRIPT" npm "$WEB" "$V" "$R"
  [ "$status" -eq 1 ]
  [[ "$output" == *"package.json pins @basic-data-infrastructure/core-ui to file:../../../../bdi-core/portal-shared"* ]]
}

@test "npm: a locked link into the source tree is reported" {
  portal
  lock '.packages["node_modules/@basic-data-infrastructure/core-ui"] = {"resolved":"../../../../bdi-core/portal-shared","link":true}'
  run --separate-stderr "$SCRIPT" npm "$WEB" "$V" "$R"
  [ "$status" -eq 1 ]
  [[ "$output" == *"entry node_modules/@basic-data-infrastructure/core-ui resolves to ../../../../bdi-core/portal-shared (a link)"* ]]
}

@test "npm: a package locked from another registry is reported" {
  portal
  lock ".packages[\"node_modules/@basic-data-infrastructure/admin-portal\"].resolved = \"https://npm.pkg.github.com/x.tgz\""
  run --separate-stderr "$SCRIPT" npm "$WEB" "$V" "$R"
  [ "$status" -eq 1 ]
  [[ "$output" == *"admin-portal resolves to https://npm.pkg.github.com/x.tgz"* ]]
}

@test "npm: the source-tree package entry a file: dependency leaves in the lock is reported" {
  portal
  lock '.packages["../../../../bdi-core/portal-shared"] = {"name":"@basic-data-infrastructure/core-ui","version":"1.0.0-SNAPSHOT"}'
  run --separate-stderr "$SCRIPT" npm "$WEB" "$V" "$R"
  [ "$status" -eq 1 ]
  [[ "$output" == *"entry ../../../../bdi-core/portal-shared resolves to nothing"* ]]
}

@test "npm: a nested @basic-data-infrastructure package from elsewhere is reported" {
  portal
  lock ".packages[\"node_modules/x/node_modules/@basic-data-infrastructure/core-ui\"] = {\"resolved\":\"https://registry.npmjs.org/y.tgz\"}"
  run --separate-stderr "$SCRIPT" npm "$WEB" "$V" "$R"
  [ "$status" -eq 1 ]
  [[ "$output" == *"node_modules/x/node_modules/@basic-data-infrastructure/core-ui"* ]]
}

@test "npm: an installed package that is a symlink is reported" {
  portal
  rm -r "$WEB/node_modules/@basic-data-infrastructure/core-ui"
  mkdir -p "$BATS_TEST_TMPDIR/portal-shared"
  ln -s "$BATS_TEST_TMPDIR/portal-shared" "$WEB/node_modules/@basic-data-infrastructure/core-ui"
  run --separate-stderr "$SCRIPT" npm "$WEB" "$V" "$R"
  [ "$status" -eq 1 ]
  [[ "$output" == *"node_modules/@basic-data-infrastructure/core-ui is a symlink"* ]]
}

@test "npm: an installed package at another version is reported" {
  portal
  printf '{"version":"1.0.0-SNAPSHOT"}' >"$WEB/node_modules/@basic-data-infrastructure/admin-portal/package.json"
  run --separate-stderr "$SCRIPT" npm "$WEB" "$V" "$R"
  [ "$status" -eq 1 ]
  [[ "$output" == *"admin-portal is at 1.0.0-SNAPSHOT, not $V"* ]]
}

@test "npm: an installed package without a package.json is reported" {
  portal
  rm "$WEB/node_modules/@basic-data-infrastructure/admin-portal/package.json"
  run --separate-stderr "$SCRIPT" npm "$WEB" "$V" "$R"
  [ "$status" -eq 1 ]
  [[ "$output" == *"node_modules/@basic-data-infrastructure/admin-portal has no package.json"* ]]
  [[ "$output" != *"is at , not"* ]]
}

@test "npm: a @basic-data-infrastructure dependency declared only as a peer counts as one" {
  portal
  jq '.dependencies = {"vue":"^3.5.0"} | .peerDependencies = {"@basic-data-infrastructure/core-ui":"'"$V"'"}' "$WEB/package.json" >"$WEB/p" && mv "$WEB/p" "$WEB/package.json"
  run --separate-stderr "$SCRIPT" npm "$WEB" "$V" "$R"
  [ "$status" -eq 0 ]
  [[ "$output" != *"no @basic-data-infrastructure dependency"* ]]
}

@test "npm: a portal with no @basic-data-infrastructure dependency is reported" {
  portal
  jq '.dependencies = {"vue":"^3.5.0"}' "$WEB/package.json" >"$WEB/p" && mv "$WEB/p" "$WEB/package.json"
  run --separate-stderr "$SCRIPT" npm "$WEB" "$V" "$R"
  [ "$status" -eq 1 ]
  [[ "$output" == *"package.json has no @basic-data-infrastructure dependency"* ]]
}

@test "bad usage exits 2" {
  run --separate-stderr "$SCRIPT" gradle x
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"usage"* ]]
  run --separate-stderr "$SCRIPT" maven "$BATS_TEST_TMPDIR/absent" "$V"
  [ "$status" -eq 2 ]
}

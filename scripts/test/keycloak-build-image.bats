#!/usr/bin/env bats
# keycloak/build-image.sh: which revision the image is labelled with, and the guard that keeps a
# multi-arch build from pushing to Docker Hub. The script is copied into a throwaway git repo, so
# clean and dirty trees are real ones; docker is a stub passed as the script's first argument,
# and every call it receives lands in STUB_LOG.
#
# Run: nix-shell -p bats python3 --run 'bats scripts/test/'

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  export STUB_LOG="$BATS_TEST_TMPDIR/stub.log"
  : >"$STUB_LOG"

  DOCKER="$BATS_TEST_TMPDIR/docker"
  cat >"$DOCKER" <<'STUB'
#!/usr/bin/env bash
echo "docker $*" >>"$STUB_LOG"
STUB
  chmod +x "$DOCKER"

  CHECKOUT="$BATS_TEST_TMPDIR/checkout"
  mkdir -p "$CHECKOUT/keycloak/docker"
  cp "$REPO_ROOT/keycloak/build-image.sh" "$CHECKOUT/keycloak/"
  echo "FROM scratch" >"$CHECKOUT/keycloak/docker/Dockerfile"
  git -C "$CHECKOUT" init -q
  git -C "$CHECKOUT" add .
  git -C "$CHECKOUT" -c user.name=test -c user.email=test@example.invalid commit -q -m init
  HEAD_SHA="$(git -C "$CHECKOUT" rev-parse HEAD)"
  SCRIPT="$CHECKOUT/keycloak/build-image.sh"
}

# The VCS_REF build argument of the one docker call.
vcs_ref() {
  grep -o 'VCS_REF=[^ ]*' "$STUB_LOG" | cut -d= -f2
}

@test "revision argument set: the image is labelled with it, not the commit" {
  run "$SCRIPT" "$DOCKER" bdi/keycloak:26-1 26 "" abc123
  [ "$status" -eq 0 ]
  [ "$(vcs_ref)" = "abc123" ]
}

@test "revision argument set on a dirty tree: used as given, no -dirty appended" {
  echo "# local change" >>"$CHECKOUT/keycloak/docker/Dockerfile"
  run "$SCRIPT" "$DOCKER" bdi/keycloak:26-1 26 "" abc123
  [ "$status" -eq 0 ]
  [ "$(vcs_ref)" = "abc123" ]
}

@test "revision argument empty on a clean tree: the commit" {
  run "$SCRIPT" "$DOCKER" bdi/keycloak:26-1 26 "" ""
  [ "$status" -eq 0 ]
  [ "$(vcs_ref)" = "$HEAD_SHA" ]
}

@test "revision argument empty on a dirty tree: the commit with -dirty" {
  echo "# local change" >>"$CHECKOUT/keycloak/docker/Dockerfile"
  run "$SCRIPT" "$DOCKER" bdi/keycloak:26-1 26 "" ""
  [ "$status" -eq 0 ]
  [ "$(vcs_ref)" = "$HEAD_SHA-dirty" ]
}

@test "no revision argument: the commit, as before the argument existed" {
  run "$SCRIPT" "$DOCKER" bdi/keycloak:26-1 26
  [ "$status" -eq 0 ]
  [ "$(vcs_ref)" = "$HEAD_SHA" ]
  grep -q -- '--target ctn' "$STUB_LOG"
  grep -q -- ' --load ' "$STUB_LOG"
}

@test "generic base target is selected explicitly" {
  run "$SCRIPT" "$DOCKER" bdi/keycloak:ctn 26 "" abc123 bdi-base bdi/keycloak-base:26-1
  [ "$status" -eq 0 ]
  grep -q -- '--target bdi-base' "$STUB_LOG"
  grep -q -- '--tag bdi/keycloak-base:26-1' "$STUB_LOG"
  [ "$(vcs_ref)" = "abc123" ]
}

@test "generic base target requires a separate image tag" {
  run "$SCRIPT" "$DOCKER" bdi/keycloak:ctn 26 "" abc123 bdi-base
  [ "$status" -eq 2 ]
  [[ "$output" == *"bdi-base target requires an image tag distinct from the CTN tag"* ]]
  [ ! -s "$STUB_LOG" ]
}

@test "generic base target cannot reuse the CTN image tag" {
  run "$SCRIPT" "$DOCKER" bdi/keycloak:ctn 26 "" abc123 bdi-base bdi/keycloak:ctn
  [ "$status" -eq 2 ]
  [[ "$output" == *"bdi-base target requires an image tag distinct from the CTN tag"* ]]
  [ ! -s "$STUB_LOG" ]
}

@test "unsupported image target is refused without calling docker" {
  run "$SCRIPT" "$DOCKER" bdi/keycloak:26-1 26 "" abc123 unknown
  [ "$status" -eq 2 ]
  [[ "$output" == *"image target must be 'ctn' or 'bdi-base'"* ]]
  [ ! -s "$STUB_LOG" ]
}

@test "multi-arch build of an image with no registry host: refused, nothing pushed" {
  run "$SCRIPT" "$DOCKER" bdi/keycloak:26-1 26 linux/amd64,linux/arm64 abc123
  [ "$status" -eq 2 ]
  [[ "$output" == *"selected image tag must start with a registry host"* ]]
  [ ! -s "$STUB_LOG" ]
}

@test "multi-arch build to a registry host: pushed, labelled with the revision argument" {
  run "$SCRIPT" "$DOCKER" localhost:5000/bdi/keycloak:26-1 26 linux/amd64,linux/arm64 abc123
  [ "$status" -eq 0 ]
  grep -q -- '--platform linux/amd64,linux/arm64 --push' "$STUB_LOG"
  [ "$(vcs_ref)" = "abc123" ]
}

@test "multi-arch base target pushes the base image tag" {
  run "$SCRIPT" "$DOCKER" bdi/keycloak:ctn 26 linux/amd64,linux/arm64 abc123 bdi-base localhost:5000/bdi/keycloak-base:26-1
  [ "$status" -eq 0 ]
  grep -q -- '--platform linux/amd64,linux/arm64 --push' "$STUB_LOG"
  grep -q -- '--target bdi-base' "$STUB_LOG"
  grep -q -- '--tag localhost:5000/bdi/keycloak-base:26-1' "$STUB_LOG"
  [ "$(vcs_ref)" = "abc123" ]
}

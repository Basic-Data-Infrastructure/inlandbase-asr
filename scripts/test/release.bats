#!/usr/bin/env bats
# pin-release.sh: pins image digests for one environment on main, and release.sh's deploy and verify
# on top of it. Nothing here reaches Azure, the cluster or GitHub:
#   - origin is a local bare repository (FAKE_ORIGIN) holding a copy of ctn-deploy/ with image pins
#     of the fixture's own (fixture_pins) and the real commit-msg hook; the run happens in a clone
#     of it (CHECKOUT) with a branch, a staged change and an unstaged change of its own, which
#     every run must leave alone;
#   - az and curl answer from a registry kept as files (FAKE_ACR; release-stubs/az explains it);
#   - kubectl answers Argo CD and pod state from origin's main (release-stubs/kubectl);
#   - a pre-push hook in the fixture tree moves origin's main when FAKE_MOVE_MAIN_FILE counts > 0.
#
# Run: nix-shell -p bats jq yq-go python3 --run 'bats scripts/test/'

DEFAULT_TICKET="COMP-2313"

digest() { printf 'sha256:%064d' "$1"; }

# A tag and/or a digest in the fake registry: repo tag-or-"-" digest revision
acr_put() {
  local repo=$1 tag=$2 dig=$3 rev=$4 r=${1//\//_}
  mkdir -p "$FAKE_ACR/tags/$r" "$FAKE_ACR/digests"
  [[ "$tag" == - ]] || printf '%s\n' "$dig" >"$FAKE_ACR/tags/$r/$tag"
  printf '%s' "$rev" >"$FAKE_ACR/digests/$r@$dig"
}

# The shared tags 1.0.0-SNAPSHOT and 26.8.2-1.0.0-SNAPSHOT point at a build of <revision>: the
# digests <n>+0 (bdi/asr), +1 (asr-frontend), +2 (asr-admin-portal) and +3 (keycloak).
shared_tags_build() { # n revision
  acr_put bdi/asr 1.0.0-SNAPSHOT "$(digest "$1")" "$2"
  acr_put bdi/asr-frontend 1.0.0-SNAPSHOT "$(digest $(($1 + 1)))" "$2"
  acr_put bdi/asr-admin-portal 1.0.0-SNAPSHOT "$(digest $(($1 + 2)))" "$2"
  acr_put bdi/keycloak 26.8.2-1.0.0-SNAPSHOT "$(digest $(($1 + 3)))" "$2"
}

pinned() { # env file key -> what origin's main pins
  git -C "$FAKE_ORIGIN" show "main:ctn-deploy/envs/$1/$2" | awk -v k="$3" '$1 == k":" {print $2}'
}

# Gives every environment in <tree> four pins of its own: digest <n>001 to <n>004 (api, participant
# portal, admin portal, keycloak), n = 1 preview, 2 dev, 3 tst, 4 acc. The values files are the
# repository's, so their shape is what pin-release.sh edits; the pins are the fixture's, so no test
# depends on which builds the environments run at the moment.
fixture_pins() { # tree
  local n=0 e f
  for e in preview dev tst acc; do
    n=$((n + 1))
    f="$1/ctn-deploy/envs/$e/asr.values.yaml"
    sed -i.bak -E \
      -e "s/^(  api: ).*/\\1$(digest "${n}001")/" \
      -e "s/^(  participantPortal: ).*/\\1$(digest "${n}002")/" \
      -e "s/^(  adminPortal: ).*/\\1$(digest "${n}003")/" "$f"
    rm -f "$f.bak"
    f="$1/ctn-deploy/envs/$e/keycloak.values.yaml"
    sed -i.bak -E -e "s/^(  digest: ).*/\\1$(digest "${n}004")/" "$f"
    rm -f "$f.bak"
    # A key the seds no longer match would leave that pin as the repository has it.
    grep -Fxq "  api: $(digest "${n}001")" "$1/ctn-deploy/envs/$e/asr.values.yaml" &&
      grep -Fxq "  participantPortal: $(digest "${n}002")" "$1/ctn-deploy/envs/$e/asr.values.yaml" &&
      grep -Fxq "  adminPortal: $(digest "${n}003")" "$1/ctn-deploy/envs/$e/asr.values.yaml" &&
      grep -Fxq "  digest: $(digest "${n}004")" "$f" ||
      { echo "fixture_pins: $e does not hold its four fixture pins" >&2; return 1; }
  done
}

load hermetic-stubs

stub_path() { # dir of the stubs to put first on PATH
  export PATH="$1:$BATS_TEST_DIRNAME/stubs:$ORIG_PATH"
  hermetic_stubs "$1" "$BATS_TEST_DIRNAME/stubs"
}

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  RELEASE="$REPO_ROOT/pin-release.sh"
  export STUB_LOG="$BATS_TEST_TMPDIR/stub.log"; : >"$STUB_LOG"
  ORIG_PATH="$PATH"
  stub_path "$BATS_TEST_DIRNAME/release-stubs"
  export RELEASE_POLL_INTERVAL=0
  export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
  export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid

  export FAKE_ORIGIN="$BATS_TEST_TMPDIR/origin.git"
  export FAKE_ACR="$BATS_TEST_TMPDIR/acr"
  # No developer's Jira credentials reach a test: the Jira step runs only where a test sets them.
  unset JIRA_BASE_URL JIRA_EMAIL JIRA_API_TOKEN FAKE_JIRA_FAIL
  export FAKE_MOVE_MAIN_FILE="$BATS_TEST_TMPDIR/move-main"
  export FAKE_MOVER="$BATS_TEST_TMPDIR/mover"
  git init -q --bare -b main "$FAKE_ORIGIN"

  local seed="$BATS_TEST_TMPDIR/seed"
  mkdir -p "$seed/.githooks"
  cp -R "$REPO_ROOT/ctn-deploy" "$seed/"
  fixture_pins "$seed"
  cp "$REPO_ROOT/.githooks/commit-msg" "$seed/.githooks/"
  cat >"$seed/.githooks/pre-push" <<'HOOK'
#!/usr/bin/env bash
# Test fixture: moves origin's main while a push is under way, as many times as the file says.
n="$(cat "$FAKE_MOVE_MAIN_FILE" 2>/dev/null || echo 0)"
[ "$n" -gt 0 ] || exit 0
echo $((n - 1)) >"$FAKE_MOVE_MAIN_FILE"
# FAKE_MOVE_MAIN_MODE: readme (default) an unrelated commit; colleague another release to dev;
# same the very commit being pushed, re-made (a push that landed although the client saw a failure).
mode="${FAKE_MOVE_MAIN_MODE:-readme}"
pushed_asr="$(git show HEAD:ctn-deploy/envs/dev/asr.values.yaml)"
pushed_msg="$(git log -1 --format=%B HEAD)"
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX
[ -d "$FAKE_MOVER" ] || git clone -q "$FAKE_ORIGIN" "$FAKE_MOVER"
git -C "$FAKE_MOVER" pull -q --ff-only origin main
case "$mode" in
  readme)
    echo "moved $n" >>"$FAKE_MOVER/README"
    git -C "$FAKE_MOVER" add README
    git -C "$FAKE_MOVER" -c core.hooksPath=/dev/null commit -q -m "docs: someone else's commit" ;;
  colleague)
    sed -i.bak -E "s/^  adminPortal: .*/  adminPortal: sha256:$(printf '%064d' 777)/" "$FAKE_MOVER/ctn-deploy/envs/dev/asr.values.yaml"
    rm -f "$FAKE_MOVER/ctn-deploy/envs/dev/asr.values.yaml.bak"
    git -C "$FAKE_MOVER" add ctn-deploy
    git -C "$FAKE_MOVER" -c core.hooksPath=/dev/null commit -q -m "chore(COMP-9998): release dev admin@colleague" ;;
  same)
    printf '%s\n' "$pushed_asr" >"$FAKE_MOVER/ctn-deploy/envs/dev/asr.values.yaml"
    git -C "$FAKE_MOVER" add ctn-deploy
    GIT_COMMITTER_DATE="2000-01-01T00:00:00Z" git -C "$FAKE_MOVER" -c core.hooksPath=/dev/null commit -q -m "$pushed_msg" ;;
esac
git -C "$FAKE_MOVER" push -q origin HEAD:refs/heads/main
HOOK
  chmod +x "$seed/.githooks/pre-push"
  echo "fixture" >"$seed/README"
  git -C "$seed" init -q -b main
  git -C "$seed" add -A
  git -C "$seed" -c core.hooksPath=/dev/null commit -q -m "chore: seed"
  git -C "$seed" push -q "$FAKE_ORIGIN" main
  MAIN_SHA="$(git -C "$seed" rev-parse HEAD)"

  CHECKOUT="$BATS_TEST_TMPDIR/checkout"
  git clone -q "$FAKE_ORIGIN" "$CHECKOUT"
  git -C "$CHECKOUT" config core.hooksPath .githooks
  git -C "$CHECKOUT" switch -q -c work
  echo "staged" >"$CHECKOUT/staged.txt"; git -C "$CHECKOUT" add staged.txt
  echo "unstaged" >>"$CHECKOUT/README"
  # A commit only this checkout has: a branch build's revision.
  BRANCH_SHA="$(git -C "$CHECKOUT" commit-tree -p HEAD -m "feat: branch work" "$(git -C "$CHECKOUT" rev-parse 'HEAD^{tree}')")"

  # The registry: every currently pinned digest exists (built from main), and the shared tags,
  # the same for every environment, point at a new build of main.
  local e f k repo
  for e in preview dev tst acc; do
    for f in asr.values.yaml:api:bdi/asr asr.values.yaml:participantPortal:bdi/asr-frontend \
             asr.values.yaml:adminPortal:bdi/asr-admin-portal keycloak.values.yaml:digest:bdi/keycloak; do
      IFS=: read -r file k repo <<<"$f"
      acr_put "$repo" - "$(pinned "$e" "$file" "$k")" "$MAIN_SHA"
    done
  done
  shared_tags_build 121 "$MAIN_SHA"
  cd "$CHECKOUT"
}

# The checkout's branch, HEAD, index and working tree, and the worktree list, in one string.
checkout_state() {
  printf '%s\n' "$(git -C "$CHECKOUT" symbolic-ref HEAD)" "$(git -C "$CHECKOUT" rev-parse HEAD)" \
    "$(git -C "$CHECKOUT" ls-files -s | shasum)" "$(git -C "$CHECKOUT" status --porcelain)" \
    "$(git -C "$CHECKOUT" diff | shasum)" "$(git -C "$CHECKOUT" worktree list --porcelain)"
}

# --- Releasing, and what the commit holds ------------------------------------------------------

@test "dev by the shared tags: exactly the three digest lines change, one commit on origin/main, verified" {
  before="$(git -C "$FAKE_ORIGIN" show main:ctn-deploy/envs/dev/asr.values.yaml)"
  kc_before="$(git -C "$FAKE_ORIGIN" show main:ctn-deploy/envs/dev/keycloak.values.yaml)"
  state="$(checkout_state)"
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  release="$(git -C "$FAKE_ORIGIN" rev-parse main)"
  # Parent is origin/main at run time; the commit holds only dev's values files.
  [ "$(git -C "$FAKE_ORIGIN" rev-parse "$release^")" = "$MAIN_SHA" ]
  [ "$(git -C "$FAKE_ORIGIN" diff-tree --no-commit-id --name-only -r "$release")" = "ctn-deploy/envs/dev/asr.values.yaml" ]
  # Only the three digest lines differ; comments and order unchanged.
  after="$(git -C "$FAKE_ORIGIN" show main:ctn-deploy/envs/dev/asr.values.yaml)"
  changed="$(diff <(echo "$before") <(echo "$after") | grep '^[<>]' || true)"
  [ "$(grep -c '^>' <<<"$changed")" -eq 3 ]
  [ "$(grep -c '^<' <<<"$changed")" -eq 3 ]
  grep -q "^>   api: $(digest 121)$" <<<"$changed"
  grep -q "^>   participantPortal: $(digest 122)$" <<<"$changed"
  grep -q "^>   adminPortal: $(digest 123)$" <<<"$changed"
  [ "$(git -C "$FAKE_ORIGIN" show main:ctn-deploy/envs/dev/keycloak.values.yaml)" = "$kc_before" ]
  # Subject with the standing ticket; body names old, new, source and revision; it passes the hook.
  msg="$(git -C "$FAKE_ORIGIN" log -1 --format=%B main)"
  [[ "$msg" == "chore($DEFAULT_TICKET): release dev api@"* ]]
  [[ "$msg" == *"old:      $(git -C "$FAKE_ORIGIN" show "$MAIN_SHA:ctn-deploy/envs/dev/asr.values.yaml" | awk '$1 == "api:" {print $2}')"* ]]
  [[ "$msg" == *"new:      $(digest 121)"* ]]
  grep -q "source:   tag 1.0.0-SNAPSHOT$" <<<"$msg"
  [[ "$msg" == *"revision: $MAIN_SHA"* ]]
  [[ "$msg" != *Co-Authored-By* ]]
  printf '%s\n' "$msg" >"$BATS_TEST_TMPDIR/msg"
  "$REPO_ROOT/.githooks/commit-msg" "$BATS_TEST_TMPDIR/msg"
  # The checkout is exactly as it was.
  [ "$(checkout_state)" = "$state" ]
  # The check passed and the rollback is printed.
  [[ "$output" == *"OK  revision bdi/asr@"*"on origin/main"* ]]
  [[ "$output" == *"OK  asr-dev/liquibase-update runs"* ]]
  [[ "$output" == *"OK  keycloak-dev/keycloak runs"* ]]
  [[ "$output" == *"dev released and verified"* ]]
  [[ "$output" == *"revert --no-edit $release"* ]]
  ! grep -q 'push.*--force\|push.*-f ' "$STUB_LOG"
}

@test "--ticket overrides the standing ticket in the subject" {
  run "$RELEASE" --env dev --yes --ticket COMP-9999
  [ "$status" -eq 0 ]
  [[ "$(git -C "$FAKE_ORIGIN" log -1 --format=%s main)" == "chore(COMP-9999): release dev "* ]]
}

@test "--image by digest releases that one image only" {
  acr_put bdi/asr - "$(digest 7)" "$BRANCH_SHA"
  run "$RELEASE" --env preview --image "api=$(digest 7)" --yes
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(pinned preview asr.values.yaml api)" = "$(digest 7)" ]
  [ "$(git -C "$FAKE_ORIGIN" diff --stat "$MAIN_SHA" main | tail -1)" = " 1 file changed, 1 insertion(+), 1 deletion(-)" ]
  [[ "$(git -C "$FAKE_ORIGIN" log -1 --format=%B main)" == *"source:   digest given"* ]]
}

@test "--tag and --keycloak-tag pick the tags" {
  acr_put bdi/asr rc1 "$(digest 21)" "$MAIN_SHA"
  acr_put bdi/asr-frontend rc1 "$(digest 22)" "$MAIN_SHA"
  acr_put bdi/asr-admin-portal rc1 "$(digest 23)" "$MAIN_SHA"
  acr_put bdi/keycloak kc-rc1 "$(digest 24)" "$MAIN_SHA"
  run "$RELEASE" --env acc --tag rc1 --keycloak --keycloak-tag kc-rc1 --yes
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(pinned acc asr.values.yaml api)" = "$(digest 21)" ]
  [ "$(pinned acc asr.values.yaml adminPortal)" = "$(digest 23)" ]
  [ "$(pinned acc keycloak.values.yaml digest)" = "$(digest 24)" ]
}

@test "--from dev copies the four digests dev pins on origin/main to tst" {
  run "$RELEASE" --env tst --from dev --keycloak --yes
  echo "$output"
  [ "$status" -eq 0 ]
  for k in api participantPortal adminPortal; do
    [ "$(pinned tst asr.values.yaml $k)" = "$(pinned dev asr.values.yaml $k)" ]
  done
  [ "$(pinned tst keycloak.values.yaml digest)" = "$(pinned dev keycloak.values.yaml digest)" ]
  [[ "$(git -C "$FAKE_ORIGIN" log -1 --format=%B main)" == *"source:   pinned on dev (origin/main)"* ]]
  # Run directly (the emergency path), it names no next rung: only release.sh knows the ladder.
  [[ "$output" != *"Next on the ladder"* ]]
}

@test "--keycloak-only writes only keycloak.values.yaml" {
  run "$RELEASE" --env dev --keycloak-only --yes
  [ "$status" -eq 0 ]
  [ "$(git -C "$FAKE_ORIGIN" diff-tree --no-commit-id --name-only -r main)" = "ctn-deploy/envs/dev/keycloak.values.yaml" ]
  [ "$(pinned dev keycloak.values.yaml digest)" = "$(digest 124)" ]
}

@test "one build on the shared tags: released to dev, then promoted to tst with the same four digests" {
  run "$RELEASE" --env dev --keycloak --yes
  echo "$output"
  [ "$status" -eq 0 ]
  dev_release="$(git -C "$FAKE_ORIGIN" rev-parse main)"
  [ "$(pinned dev asr.values.yaml api)" = "$(digest 121)" ]
  [ "$(pinned dev asr.values.yaml participantPortal)" = "$(digest 122)" ]
  [ "$(pinned dev asr.values.yaml adminPortal)" = "$(digest 123)" ]
  [ "$(pinned dev keycloak.values.yaml digest)" = "$(digest 124)" ]
  run "$RELEASE" --env tst --from dev --keycloak --yes
  echo "$output"
  [ "$status" -eq 0 ]
  tst_release="$(git -C "$FAKE_ORIGIN" rev-parse main)"
  [ "$(pinned tst asr.values.yaml api)" = "$(digest 121)" ]
  [ "$(pinned tst asr.values.yaml participantPortal)" = "$(digest 122)" ]
  [ "$(pinned tst asr.values.yaml adminPortal)" = "$(digest 123)" ]
  [ "$(pinned tst keycloak.values.yaml digest)" = "$(digest 124)" ]
  # Two commits on main, each touching only its own environment's values files.
  [ "$(git -C "$FAKE_ORIGIN" rev-list --count "$MAIN_SHA..main")" -eq 2 ]
  [ "$(git -C "$FAKE_ORIGIN" rev-parse "$tst_release^")" = "$dev_release" ]
  [ "$(git -C "$FAKE_ORIGIN" diff-tree --no-commit-id --name-only -r "$dev_release")" = "$(printf 'ctn-deploy/envs/dev/asr.values.yaml\nctn-deploy/envs/dev/keycloak.values.yaml')" ]
  [ "$(git -C "$FAKE_ORIGIN" diff-tree --no-commit-id --name-only -r "$tst_release")" = "$(printf 'ctn-deploy/envs/tst/asr.values.yaml\nctn-deploy/envs/tst/keycloak.values.yaml')" ]
}

# --- Refusals before anything is written -----------------------------------------------------------

assert_nothing_pushed() {
  [ "$(git -C "$FAKE_ORIGIN" rev-parse main)" = "$MAIN_SHA" ]
  [ "$(git -C "$CHECKOUT" worktree list | wc -l | tr -d ' ')" = 1 ]
}

@test "a tag the registry does not hold stops the run, naming the image" {
  run "$RELEASE" --env dev --tag nosuchtag --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi/asr:nosuchtag: cnclbdidashacr holds no such tag"* ]]
  assert_nothing_pushed
}

@test "an empty registry answer stops the run" {
  : >"$FAKE_ACR/tags/bdi_asr-frontend/1.0.0-SNAPSHOT"
  run "$RELEASE" --env dev --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi/asr-frontend:1.0.0-SNAPSHOT:"*"no such tag (or answered nothing)"* ]]
  assert_nothing_pushed
}

@test "a digest the registry does not hold stops the run" {
  run "$RELEASE" --env dev --image "api=$(digest 999)" --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi/asr@$(digest 999): cnclbdidashacr does not hold this digest"* ]]
  assert_nothing_pushed
}

@test "a malformed digest stops the run" {
  run "$RELEASE" --env dev --image "api=sha256:abc" --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi/asr: 'sha256:abc' is not a sha256:<64 hex> digest"* ]]
  assert_nothing_pushed
}

@test "nothing to release: same digests give no commit and exit 0" {
  run "$RELEASE" --env dev --image "api=$(pinned dev asr.values.yaml api)" --yes
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Nothing to release: dev already pins every image in scope"* ]]
  assert_nothing_pushed
  ! grep -q ' get application ' "$STUB_LOG"
}

# --- Which build may go where ---------------------------------------------------------------------

@test "tst and acc refuse a branch build, a dirty build and an unlabelled image; the output names the rule" {
  acr_put bdi/asr - "$(digest 41)" "$BRANCH_SHA"
  acr_put bdi/asr - "$(digest 42)" "$MAIN_SHA-dirty"
  acr_put bdi/asr - "$(digest 43)" ""
  acr_put bdi/asr - "$(digest 44)" "0123456789abcdef0123456789abcdef01234567"
  for e in tst acc; do
    for n in 41 42 43 44; do
      run "$RELEASE" --env "$e" --image "api=$(digest $n)" --yes
      echo "$e $n: $output"
      [ "$status" -eq 1 ]
      [[ "$output" == *"REFUSED bdi/asr@"* ]]
      [[ "$output" == *"$e takes only builds of a commit on origin/main, never -dirty"* ]]
    done
  done
  [[ "$output" == *"not on origin/main"* ]]
  assert_nothing_pushed
}

@test "a branch build on the shared tags reaches dev, never tst or acc" {
  shared_tags_build 201 "$BRANCH_SHA"
  for e in tst acc; do
    run "$RELEASE" --env "$e" --yes
    echo "$e: $output"
    [ "$status" -eq 1 ]
    [[ "$output" == *"REFUSED bdi/asr@"*"not on origin/main"* ]]
    [[ "$output" == *"$e takes only builds of a commit on origin/main, never -dirty"* ]]
    assert_nothing_pushed
  done
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(pinned dev asr.values.yaml api)" = "$(digest 201)" ]
}

@test "dev and preview take a branch build and a dirty build, and say which check applied" {
  acr_put bdi/asr - "$(digest 41)" "$BRANCH_SHA"
  run "$RELEASE" --env dev --image "api=$(digest 41)" --yes
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Revision check: dev takes main, branch and dirty builds"* ]]
  [[ "$output" == *"OK  revision bdi/asr@"*"$BRANCH_SHA: not on origin/main"* ]]
  acr_put bdi/asr - "$(digest 42)" "$MAIN_SHA-dirty"
  run "$RELEASE" --env preview --image "api=$(digest 42)" --yes
  [ "$status" -eq 0 ]
  [[ "$output" == *"dirty build of $MAIN_SHA"* ]]
}

@test "--expect-revision refuses an image built from another revision" {
  run "$RELEASE" --env dev --expect-revision "$BRANCH_SHA" --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"is not the build this run expects ($BRANCH_SHA)"* ]]
  assert_nothing_pushed
}

# --- Getting onto main ----------------------------------------------------------------------------

@test "main moved once: re-fetched, rebuilt on the new main, pushed as a fast-forward" {
  echo 1 >"$FAKE_MOVE_MAIN_FILE"
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"main moved"*"attempt 2 of 3"* ]]
  release="$(git -C "$FAKE_ORIGIN" rev-parse main)"
  moved="$(git -C "$FAKE_ORIGIN" rev-parse "$release^")"
  [ "$moved" != "$MAIN_SHA" ]
  [ "$(git -C "$FAKE_ORIGIN" log -1 --format=%s "$moved")" = "docs: someone else's commit" ]
  [ "$(git -C "$FAKE_ORIGIN" rev-list --count main)" = 3 ]
}

@test "main kept moving: stops after the bounded attempts with nothing pushed" {
  echo 99 >"$FAKE_MOVE_MAIN_FILE"
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"main moved under every one of 3 attempts; nothing pushed"* ]]
  # main holds only the three foreign commits, no release commit.
  [ -z "$(git -C "$FAKE_ORIGIN" log --format=%s main | grep 'release dev' || true)" ]
  [ "$(git -C "$CHECKOUT" worktree list | wc -l | tr -d ' ')" = 1 ]
}

@test "a push refused while main stayed put stops with nothing pushed" {
  printf '#!/bin/sh\necho "denied by fixture" >&2\nexit 1\n' >"$FAKE_ORIGIN/hooks/pre-receive"
  chmod +x "$FAKE_ORIGIN/hooks/pre-receive"
  run "$RELEASE" --env dev --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"to main failed and main did not move; nothing pushed"* ]]
  assert_nothing_pushed
}

# --- The post-release check -----------------------------------------------------------------------

@test "timeout: the Applications never reach the release commit; exit 1 with the revert command" {
  export FAKE_ARGO=stale FAKE_ARGO_STALE_SHA="$MAIN_SHA"
  run "$RELEASE" --env dev --yes --timeout 0
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"TIMEOUT: after 0s the Applications are not Synced/Healthy at"* ]]
  [[ "$output" == *"git -C \"\$d\" revert --no-edit $(git -C "$FAKE_ORIGIN" rev-parse main)"* ]]
}

@test "mismatch: synced, but a pod runs another digest; exit 1 with the revert command" {
  export FAKE_PODS=mismatch
  run "$RELEASE" --env dev --yes --timeout 0
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"MISMATCH: the Applications are synced, but a running image is not the pinned digest"* ]]
  [[ "$output" == *"asr-dev/ctn-asr-api runs sha256:0000"* ]]
  [[ "$output" == *"revert --no-edit $(git -C "$FAKE_ORIGIN" rev-parse main)"* ]]
}

@test "one stale pod among several is a mismatch" {
  export FAKE_PODS=one-stale
  run "$RELEASE" --env dev --yes --timeout 0
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"MISMATCH"* ]]
  [[ "$output" == *"OK  asr-dev/ctn-asr-api runs"* ]]
  [[ "$output" == *"asr-dev/ctn-asr-api runs sha256:0000"* ]]
}

@test "an Application that reports only .status.sync.revision passes the check" {
  export FAKE_ARGO=single
  run "$RELEASE" --env dev --yes --timeout 0
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"dev released and verified"* ]]
}

@test "an empty pin fails the post-release check, naming it" {
  source "$RELEASE"
  preview_select_env dev
  read_pins "$CHECKOUT/ctn-deploy/envs/dev"
  PINNED_KEYCLOAK=""
  ! pods_ok || false
  [[ "$POD_REPORT" == *"keycloak-dev/keycloak: no pinned digest"* ]]
}

@test "every kubectl call of the post-release check carries a request timeout" {
  run "$RELEASE" --env dev --yes --timeout 0
  [ "$status" -eq 0 ]
  calls="$(grep -E '^kubectl .* get (application|pod) ' "$STUB_LOG")"
  [ -n "$calls" ]
  ! grep -v -- '--request-timeout=' <<<"$calls"
}

@test "the registry token never appears on a command line, and az hands out one token per run" {
  run "$RELEASE" --env dev --keycloak --dry-run
  [ "$status" -eq 0 ]
  run grep -E 'Bearer|fake-access-token|fake-refresh-token' "$STUB_LOG"
  [ "$status" -eq 1 ]
  [ "$(grep -c '^az acr login ' "$STUB_LOG")" -eq 1 ]
}

@test "main moved with another release to this environment: stops, names it, never pushes over it" {
  echo 1 >"$FAKE_MOVE_MAIN_FILE"
  export FAKE_MOVE_MAIN_MODE=colleague
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"changed ctn-deploy/envs/dev/ meanwhile"* ]]
  [[ "$output" == *"release dev admin@colleague"* ]]
  [[ "$output" == *"nothing pushed"* ]]
  [ "$(git -C "$FAKE_ORIGIN" log -1 --format=%s main)" = "chore(COMP-9998): release dev admin@colleague" ]
  [ "$(pinned dev asr.values.yaml adminPortal)" = "$(digest 777)" ]
}

@test "a push that landed although the client saw a failure is verified, not reported as nothing to release" {
  echo 1 >"$FAKE_MOVE_MAIN_FILE"
  export FAKE_MOVE_MAIN_MODE=same
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" != *"Nothing to release"* ]]
  [[ "$output" == *"main already pins exactly these digests"* ]]
  [[ "$output" == *"dev released and verified"* ]]
  [ "$(pinned dev asr.values.yaml api)" = "$(digest 121)" ]
  [ "$(git -C "$FAKE_ORIGIN" rev-list --count main)" = 2 ]
}

@test "the run removes only its own worktree and prunes no one else's" {
  git -C "$CHECKOUT" worktree add -q --detach "$BATS_TEST_TMPDIR/other-wt"
  rm -rf "$BATS_TEST_TMPDIR/other-wt"
  run "$RELEASE" --env dev --dry-run
  [ "$status" -eq 0 ]
  git -C "$CHECKOUT" worktree list --porcelain | grep -q "other-wt"
  [ "$(git -C "$CHECKOUT" worktree list | wc -l | tr -d ' ')" = 2 ]
}

# --- Command line ---------------------------------------------------------------------------------

@test "two environments, or an unknown one, are refused with the usage text before any az call" {
  run "$RELEASE" --env dev --env tst --dry-run
  [ "$status" -eq 2 ]
  [[ "$output" == *"one environment per run"* ]]
  [[ "$output" == *"Usage:"* ]]
  run "$RELEASE" --env prod --dry-run
  [ "$status" -eq 2 ]
  [[ "$output" == *"unknown environment: prod"* ]]
  [[ "$output" == *"Usage:"* ]]
  run "$RELEASE" --dry-run
  [ "$status" -eq 2 ]
  [ ! -s "$STUB_LOG" ]
}

@test "--from and --image together, a bad ticket, an unknown image: usage errors" {
  run "$RELEASE" --env tst --from dev --image "api=$(digest 1)"
  [ "$status" -eq 2 ]
  run "$RELEASE" --env tst --ticket 2313
  [ "$status" -eq 2 ]
  run "$RELEASE" --env tst --image "db=$(digest 1)"
  [ "$status" -eq 2 ]
  run "$RELEASE" --env tst --from tst
  [ "$status" -eq 2 ]
}

@test "--dry-run prints the diff and the message, pushes nothing and needs no cluster" {
  state="$(checkout_state)"
  run "$RELEASE" --env dev --dry-run
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"-  api: $(pinned dev asr.values.yaml api)"* ]]
  [[ "$output" == *"+  api: $(digest 121)"* ]]
  [[ "$output" == *"chore($DEFAULT_TICKET): release dev api@"* ]]
  [[ "$output" == *"Dry run: nothing committed, nothing pushed"* ]]
  assert_nothing_pushed
  [ "$(checkout_state)" = "$state" ]
  ! grep -q '^kubectl ' "$STUB_LOG"
}

@test "without --yes and without a terminal a real run is refused before committing" {
  run "$RELEASE" --env dev </dev/null
  [ "$status" -eq 1 ]
  [[ "$output" == *"no terminal to confirm the push to main"* ]]
  assert_nothing_pushed
}

@test "the release never touches a realm, a database or a reset path" {
  ! grep -nE 'DELETE|admin/realms|DROP |execute-sql|RESET_|rollout restart|kubectl .*(delete|patch|apply|exec)' "$RELEASE" \
    | grep -v '^[0-9]*: *#'
}

# --- The values writer ----------------------------------------------------------------------------

@test "values_set rewrites exactly one line and refuses a missing or doubled key" {
  source "$RELEASE"
  f="$BATS_TEST_TMPDIR/v.yaml"
  cp "$REPO_ROOT/ctn-deploy/envs/tst/asr.values.yaml" "$f"
  values_set "$f" imageDigests participantPortal "$(digest 5)"
  [ "$(diff "$REPO_ROOT/ctn-deploy/envs/tst/asr.values.yaml" "$f" | grep -c '^[<>]')" -eq 2 ]
  [ "$(values_get "$f" imageDigests participantPortal)" = "$(digest 5)" ]
  ! values_set "$f" imageDigests nosuchkey "$(digest 5)" || false
  ! values_set "$f" imageDigests api "sha256:nothex" || false
  printf 'imageDigests:\n  api: %s\n  api: %s\n' "$(digest 1)" "$(digest 2)" >"$f"
  ! values_set "$f" imageDigests api "$(digest 5)" || false
  # A key of the same name under another section is not it.
  printf 'other:\n  api: x\nimageDigests:\n  api: %s\n' "$(digest 1)" >"$f"
  values_set "$f" imageDigests api "$(digest 5)"
  [ "$(sed -n 2p "$f")" = "  api: x" ]
  [ "$(sed -n 4p "$f")" = "  api: $(digest 5)" ]
}

@test "values_set keeps a trailing comment on the key line" {
  source "$RELEASE"
  f="$BATS_TEST_TMPDIR/v.yaml"
  printf 'imageDigests:\n  api: %s  # pinned by hand\n' "$(digest 1)" >"$f"
  [ "$(values_get "$f" imageDigests api)" = "$(digest 1)" ]
  values_set "$f" imageDigests api "$(digest 5)"
  [ "$(sed -n 2p "$f")" = "  api: $(digest 5)  # pinned by hand" ]
}

# --- The tickets a release brings (COMP-2383) -----------------------------------------------------

# A commit on origin's main from a second clone, so the registry can hold builds of several revisions.
# Sets REV to the new commit. $1 is the ticket number; the commit subject carries it as COMP-<n>.
push_commit() { # key
  local w="$BATS_TEST_TMPDIR/pusher"
  [[ -d "$w" ]] || git clone -q "$FAKE_ORIGIN" "$w"
  git -C "$w" pull -q --ff-only origin main
  echo "$1 $RANDOM" >>"$w/work.txt"
  git -C "$w" add work.txt
  git -C "$w" -c core.hooksPath=/dev/null commit -q -m "feat(COMP-$1): work"
  git -C "$w" push -q origin HEAD:refs/heads/main
  REV="$(git -C "$w" rev-parse HEAD)"
}

release_msg() { git -C "$FAKE_ORIGIN" log -1 --format=%B main; }

@test "tickets: the first release of an environment says it has no earlier revision, and still succeeds" {
  push_commit 101; shared_tags_build 131 "$REV"
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  msg="$(release_msg)"
  [[ "$msg" == *"Released tickets: none"* ]]
  [[ "$msg" == *"bdi/asr: no earlier revision recorded for dev, so its tickets are not listed"* ]]
  [[ "$output" == *"Released tickets: none"* ]]
}

@test "tickets: a later release lists the tickets from the previous revision of that environment to the new one" {
  push_commit 101; r1=$REV; shared_tags_build 131 "$r1"
  run "$RELEASE" --env dev --yes
  [ "$status" -eq 0 ]
  push_commit 102; push_commit 103; shared_tags_build 141 "$REV"
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  msg="$(release_msg)"
  [[ "$msg" == *$'Released tickets:\nCOMP-102\nCOMP-103'* ]]
  [[ "$msg" != *"COMP-101"* ]]
  printf '%s\n' "$msg" >"$BATS_TEST_TMPDIR/msg"
  "$REPO_ROOT/.githooks/commit-msg" "$BATS_TEST_TMPDIR/msg"
}

@test "tickets: a dry run prints the section in the commit message and commits nothing" {
  push_commit 101; shared_tags_build 131 "$REV"
  run "$RELEASE" --env dev --dry-run
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Released tickets: none"* ]]
  [ "$(git -C "$FAKE_ORIGIN" log -1 --format=%s main)" = "feat(COMP-101): work" ]
}

@test "tickets: a dry run over a real range lists the keys and commits nothing" {
  push_commit 101; shared_tags_build 131 "$REV"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  push_commit 102; push_commit 103; shared_tags_build 141 "$REV"
  before="$(git -C "$FAKE_ORIGIN" rev-parse main)"
  run "$RELEASE" --env dev --dry-run
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *$'Released tickets:\nCOMP-102\nCOMP-103'* ]]
  [ "$(git -C "$FAKE_ORIGIN" rev-parse main)" = "$before" ]
}

@test "tickets: promoting to tst the revision dev already runs lists what came since tst's own previous revision" {
  push_commit 101; r1=$REV; shared_tags_build 131 "$r1"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  run "$RELEASE" --env tst --from dev --yes;  [ "$status" -eq 0 ]
  [[ "$(release_msg)" == *"bdi/asr: no earlier revision recorded for tst"* ]]
  push_commit 102; shared_tags_build 141 "$REV"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  push_commit 103; shared_tags_build 151 "$REV"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  # dev's previous revision holds 103 only; tst last ran r1, so tst gets 102 and 103.
  [[ "$(release_msg)" == *$'Released tickets:\nCOMP-103'* ]]
  run "$RELEASE" --env tst --from dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$(release_msg)" == *$'Released tickets:\nCOMP-102\nCOMP-103'* ]]
}

@test "tickets: a release whose images keep their revision lists no tickets and says so" {
  push_commit 101; shared_tags_build 131 "$REV"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  shared_tags_build 141 "$REV"
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  msg="$(release_msg)"
  [[ "$msg" == *"Released tickets: none"* ]]
  [[ "$msg" == *"bdi/asr: revision unchanged"*", no tickets"* ]]
}

@test "tickets: the keys are the union across the images in scope, once each" {
  push_commit 101; r1=$REV; shared_tags_build 131 "$r1"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  push_commit 102; r2=$REV; push_commit 103; r3=$REV
  acr_put bdi/asr 1.0.0-SNAPSHOT "$(digest 141)" "$r2"
  acr_put bdi/asr-frontend 1.0.0-SNAPSHOT "$(digest 142)" "$r3"
  acr_put bdi/asr-admin-portal 1.0.0-SNAPSHOT "$(digest 143)" "$r1"
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  msg="$(release_msg)"
  [[ "$msg" == *$'Released tickets:\nCOMP-102\nCOMP-103'* ]]
  [[ "$msg" == *"bdi/asr-admin-portal: revision unchanged"* ]]
}

@test "tickets: a dirty build's revision is read without its -dirty suffix" {
  push_commit 101; r1=$REV; shared_tags_build 131 "$r1-dirty"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  push_commit 102; shared_tags_build 141 "$REV"
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$(release_msg)" == *$'Released tickets:\nCOMP-102'* ]]
}

@test "tickets: Keycloak in scope lists its own range, in the same sorted union as the ASR images" {
  push_commit 101; r1=$REV; shared_tags_build 131 "$r1"
  run "$RELEASE" --env dev --keycloak --yes;  [ "$status" -eq 0 ]
  push_commit 102; r2=$REV; push_commit 103; r3=$REV
  # COMP-103 reaches the union only through Keycloak's range.
  shared_tags_build 141 "$r2"
  acr_put bdi/keycloak 26.8.2-1.0.0-SNAPSHOT "$(digest 144)" "$r3"
  run "$RELEASE" --env dev --keycloak --yes
  echo "$output"
  [ "$status" -eq 0 ]
  msg="$(release_msg)"
  [[ "$msg" == *$'Released tickets:\nCOMP-102\nCOMP-103\n'* ]]
  [ "$(grep -c '^COMP-103$' <<<"$msg")" -eq 1 ]
  [ "$(grep -c '^COMP-102$' <<<"$msg")" -eq 1 ]
  [[ "$msg" == *"bdi/keycloak: ${r1:0:12}..${r3:0:12}"* ]]
}

@test "tickets: after a --frontend-only release, a full release walks back per image to that image's own previous revision" {
  push_commit 101; r1=$REV; shared_tags_build 131 "$r1"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  push_commit 102; r2=$REV; shared_tags_build 141 "$r2"
  run "$RELEASE" --env dev --frontend-only --yes;  [ "$status" -eq 0 ]
  # The newest commit to asr.values.yaml names no bdi/asr block: previous_revision must walk past it.
  push_commit 103; r3=$REV; shared_tags_build 151 "$r3"
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  msg="$(release_msg)"
  [[ "$msg" == *$'Released tickets:\nCOMP-102\nCOMP-103\n'* ]]
  [[ "$msg" == *"bdi/asr: ${r1:0:12}..${r3:0:12}"* ]]
  [[ "$msg" == *"bdi/asr-frontend: ${r2:0:12}..${r3:0:12}"* ]]
  [[ "$msg" == *"bdi/asr-admin-portal: ${r2:0:12}..${r3:0:12}"* ]]
}

@test "tickets: an image with no revision label is noted, and the release still succeeds" {
  push_commit 101; shared_tags_build 131 "$REV"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  acr_put bdi/asr 1.0.0-SNAPSHOT "$(digest 141)" ""
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$(release_msg)" == *"bdi/asr: the image carries no revision label"* ]]
}

@test "tickets: a revision this checkout does not have is noted, and the release still succeeds" {
  push_commit 101; shared_tags_build 131 "$REV"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  acr_put bdi/asr 1.0.0-SNAPSHOT "$(digest 141)" 0123456789abcdef0123456789abcdef01234567
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$(release_msg)" == *"names a commit this checkout does not have (a branch build?)"* ]]
}

# Reverts origin's newest commit from the pusher clone (the rollback command of a release's output).
revert_origin_head() {
  local w="$BATS_TEST_TMPDIR/pusher"
  [[ -d "$w" ]] || git clone -q "$FAKE_ORIGIN" "$w"
  git -C "$w" pull -q --ff-only origin main
  git -C "$w" revert --no-edit HEAD >/dev/null
  git -C "$w" push -q origin HEAD:refs/heads/main
}

@test "tickets: a release to an ancestor of the previous revision is a rollback that names both revisions and lists nothing" {
  push_commit 101; r1=$REV; push_commit 102; r2=$REV; shared_tags_build 131 "$r2"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  shared_tags_build 141 "$r1"
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  msg="$(release_msg)"
  [[ "$msg" == *"Released tickets: none"* ]]
  [[ "$msg" == *"bdi/asr: rollback, ${r1:0:12} is an ancestor of ${r2:0:12}"* ]]
  [[ "$msg" != *"COMP-102"* ]]
  [[ "$msg" != *"COMP-101"* ]]
}

@test "tickets: revisions on sibling histories keep the prev..new note and list what only the new one has" {
  push_commit 101; r1=$REV; shared_tags_build 131 "$r1"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  side="$(git -C "$CHECKOUT" commit-tree -p "$MAIN_SHA" -m "feat(COMP-201): side work" "$(git -C "$CHECKOUT" rev-parse "$MAIN_SHA^{tree}")")"
  shared_tags_build 141 "$side"
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  msg="$(release_msg)"
  [[ "$msg" == *$'Released tickets:\nCOMP-201'* ]]
  [[ "$msg" == *"bdi/asr: ${r1:0:12}..${side:0:12}"* ]]
  [[ "$msg" != *"rollback, "* ]]
}

@test "tickets: after a git revert of a release, the next release measures from the revision the revert restored" {
  push_commit 101; r1=$REV; shared_tags_build 131 "$r1"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  push_commit 102; shared_tags_build 141 "$REV"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  revert_origin_head
  push_commit 103; r3=$REV; shared_tags_build 151 "$r3"
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  msg="$(release_msg)"
  [[ "$msg" == *$'Released tickets:\nCOMP-102\nCOMP-103'* ]]
  [[ "$msg" == *"bdi/asr: ${r1:0:12}..${r3:0:12}"* ]]
}

@test "tickets: after a revert of that revert, the next release measures from the re-instated release" {
  push_commit 101; shared_tags_build 131 "$REV"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  push_commit 102; r2=$REV; shared_tags_build 141 "$r2"
  run "$RELEASE" --env dev --yes;  [ "$status" -eq 0 ]
  revert_origin_head
  revert_origin_head
  push_commit 103; r3=$REV; shared_tags_build 151 "$r3"
  run "$RELEASE" --env dev --yes
  echo "$output"
  [ "$status" -eq 0 ]
  msg="$(release_msg)"
  [[ "$msg" == *$'Released tickets:\nCOMP-103'* ]]
  [[ "$msg" != *"COMP-102"* ]]
  [[ "$msg" == *"bdi/asr: ${r2:0:12}..${r3:0:12}"* ]]
}

# --- release.sh on top of pin-release.sh ----------------------------------------------------------------

@test "release.sh release runs pin-release.sh for its environment" {
  cp "$REPO_ROOT/release.sh" "$REPO_ROOT/preview-lib.sh" "$REPO_ROOT/pin-release.sh" "$REPO_ROOT/pom.xml" "$CHECKOUT/"
  mkdir -p "$CHECKOUT/scripts/release"
  cp "$REPO_ROOT/scripts/release/release-baseline.sh" "$CHECKOUT/scripts/release/"
  run "$CHECKOUT/release.sh" --env dev release --dry-run --keycloak-only
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Release to dev"* ]]
  [[ "$output" == *"+  digest: $(digest 124)"* ]]
  assert_nothing_pushed
}

# A copy of release.sh with a pin-release.sh that only records how it was called, and mvn faked.
fake_deploy_repo() {
  D="$BATS_TEST_TMPDIR/deployrepo"
  mkdir -p "$D" "$BATS_TEST_TMPDIR/bin"
  cp "$REPO_ROOT/release.sh" "$REPO_ROOT/preview-lib.sh" "$REPO_ROOT/pom.xml" "$D/"
  mkdir -p "$D/ctn-deploy"
  cp "$REPO_ROOT/ctn-deploy/ladder.yaml" "$D/ctn-deploy/"
  cat >"$D/pin-release.sh" <<'FAKE'
#!/usr/bin/env bash
# Fake pin-release.sh: sourced it defines pin_in; run it records its arguments.
pin_in() { :; }
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then echo "pin-release.sh $*" >>"$STUB_LOG"; exit "${FAKE_RELEASE_STATUS:-0}"; fi
FAKE
  chmod +x "$D/pin-release.sh"
  printf '#!/usr/bin/env bash\necho "mvn $*" >>"$STUB_LOG"\n' >"$BATS_TEST_TMPDIR/bin/mvn"
  chmod +x "$BATS_TEST_TMPDIR/bin/mvn"
  # The container scanners a versioned build probes for (FAKE_SCANNERS names the ones present), so a real
  # Docker or Trivy on this machine never answers for them.
  cp "$BATS_TEST_DIRNAME"/scanner-stubs/* "$BATS_TEST_TMPDIR/bin/"
  git -C "$D" init -q -b main && git -C "$D" add -A && git -C "$D" -c core.hooksPath=/dev/null commit -q -m "chore: copy"
  # An origin whose main is this commit, so HEAD starts out as a clean commit on origin/main.
  git init -q --bare -b main "$BATS_TEST_TMPDIR/deployorigin.git"
  git -C "$D" remote add origin "$BATS_TEST_TMPDIR/deployorigin.git"
  git -C "$D" push -q origin main
  git -C "$D" fetch -q origin
  stub_path "$BATS_TEST_TMPDIR/bin"
  cd "$D"
}

# Nothing was built, pushed or released: no mvn, no az acr build, no pin-release.sh.
assert_nothing_built() {
  run grep -q '^mvn ' "$STUB_LOG"
  [ "$status" -eq 1 ]
  run grep -q 'acr build' "$STUB_LOG"
  [ "$status" -eq 1 ]
  ! grep -q '^pin-release.sh' "$STUB_LOG"
}

@test "release.sh deploy to tst from a commit not on origin/main is refused before anything is built or pushed" {
  fake_deploy_repo
  echo "branch work" >"$D/branch.txt"
  git -C "$D" add branch.txt && git -C "$D" -c core.hooksPath=/dev/null commit -q -m "feat: branch work"
  run "$D/release.sh" --env tst deploy --no-version --yes --ticket COMP-9999
  echo "$output"
  # The ladder refuses a build to tst outright, before the clean-commit check could run.
  [ "$status" -eq 2 ]
  [[ "$output" == *"deploy builds only to dev, the first rung; tst takes only a promotion from dev"* ]]
  assert_nothing_built
  [ -z "$(git -C "$D" tag)" ]
  # The clean-commit rule still holds where a build must be of main: a versioned build to dev.
  run "$D/release.sh" --env dev deploy --version 0.9.0 --notes-since HEAD~1 --yes --ticket COMP-9999
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"--version 0.9.0 takes only a build of a clean commit on origin/main"* ]]
  [[ "$output" == *"is not on origin/main"* ]]
  assert_nothing_built
  [ -z "$(git -C "$D" tag)" ]
}

@test "release.sh deploy to acc with an untracked file, or with --skip-jars, is refused before building" {
  fake_deploy_repo
  echo "scratch" >"$D/untracked.txt"
  run "$D/release.sh" --env acc deploy --no-version --yes
  echo "$output"
  [ "$status" -eq 2 ]
  [[ "$output" == *"acc takes only a promotion from preview"* ]]
  assert_nothing_built
  # A versioned build to dev applies the clean-build rule acc used to.
  run "$D/release.sh" --env dev deploy --version 0.9.0 --notes-since HEAD --yes
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"untracked.txt"* ]]
  assert_nothing_built
  rm "$D/untracked.txt"
  run "$D/release.sh" --env dev deploy --version 0.9.0 --notes-since HEAD --skip-jars --yes
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"--skip-jars"* ]]
  assert_nothing_built
}

@test "release.sh deploy refuses a malformed --ticket before building" {
  fake_deploy_repo
  run "$D/release.sh" --env dev deploy --yes --ticket 9999
  [ "$status" -eq 2 ]
  [[ "$output" == *"--ticket must be COMP-<n>"* ]]
  assert_nothing_built
}

@test "release.sh deploy to dev builds a branch commit and releases it" {
  fake_deploy_repo
  echo "branch work" >"$D/branch.txt"
  git -C "$D" add branch.txt && git -C "$D" -c core.hooksPath=/dev/null commit -q -m "feat: branch work"
  run "$D/release.sh" --env dev deploy --no-version --yes
  echo "$output"
  [ "$status" -eq 0 ]
  grep -qE "^mvn .*-Dquarkus.container-image.tag=1.0.0-SNAPSHOT( |$)" "$STUB_LOG"
  grep -q "^pin-release.sh --env dev --expect-revision $(git -C "$D" rev-parse HEAD) " "$STUB_LOG"
}

@test "release.sh deploy to dev from a clean origin/main commit builds, pushes and releases it; it restarts and tags nothing" {
  fake_deploy_repo
  run "$D/release.sh" --env dev deploy --no-version --yes --ticket COMP-9999
  echo "$output"
  [ "$status" -eq 0 ]
  rev="$(git -C "$D" rev-parse HEAD)"
  grep -qE "^mvn .*-f asr-service/pom.xml clean package.*-Dquarkus.container-image.tag=1.0.0-SNAPSHOT( |$)" "$STUB_LOG"
  grep -qx "pin-release.sh --env dev --expect-revision $rev --image api=1.0.0-SNAPSHOT --image frontend=1.0.0-SNAPSHOT --image admin=1.0.0-SNAPSHOT --ticket COMP-9999 --yes" "$STUB_LOG"
  [ -z "$(git -C "$D" tag)" ]
  [[ "$output" == *"DEV deploy released and verified"* ]]
  run grep -qE '^kubectl .*(rollout restart|patch )' "$STUB_LOG"
  [ "$status" -eq 1 ]
}

@test "release.sh deploy fails when the release fails, and says so" {
  fake_deploy_repo
  export FAKE_RELEASE_STATUS=1
  run "$D/release.sh" --env dev deploy --no-version --frontend-only --yes
  [ "$status" -eq 1 ]
  [[ "$output" == *"DEV release FAILED"* ]]
  [[ "$output" != *"released and verified"* ]]
}

@test "release.sh deploy --dry-run names the release it would run and builds nothing for real" {
  fake_deploy_repo
  run "$D/release.sh" --env dev deploy --no-version --dry-run --keycloak-only
  [ "$status" -eq 0 ]
  [[ "$output" == *"DRY-RUN: would release: pin-release.sh --env dev --expect-revision "*" --image keycloak=26.8.2-1.0.0-SNAPSHOT"* ]]
  [[ "$output" != *"1.0.0-SNAPSHOT-"* ]]
  ! grep -q '^pin-release.sh' "$STUB_LOG"
}

@test "release.sh deploy --reset is refused before any az or kubectl call" {
  fake_deploy_repo
  run "$D/release.sh" --env preview deploy --reset --yes
  [ "$status" -eq 2 ]
  [[ "$output" == *"deploy --reset is refused"* ]]
  [ ! -s "$STUB_LOG" ]
}

@test "release.sh verify compares the running pods with the digests main pins" {
  cp "$REPO_ROOT/release.sh" "$REPO_ROOT/preview-lib.sh" "$REPO_ROOT/pin-release.sh" "$REPO_ROOT/pom.xml" "$CHECKOUT/"
  mkdir -p "$CHECKOUT/scripts/release"
  cp "$REPO_ROOT/scripts/release/release-baseline.sh" "$CHECKOUT/scripts/release/"
  mkdir -p "$BATS_TEST_TMPDIR/vbin"
  ln -s "$BATS_TEST_DIRNAME/release-stubs/kubectl" "$BATS_TEST_TMPDIR/vbin/kubectl"
  stub_path "$BATS_TEST_TMPDIR/vbin"
  run "$CHECKOUT/release.sh" --env dev verify --keycloak
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"OK  bdi/asr (liquibase-update) runs the pinned $(pinned dev asr.values.yaml api)"* ]]
  [[ "$output" == *"OK  bdi/keycloak runs the pinned $(pinned dev keycloak.values.yaml digest)"* ]]
  export FAKE_PODS=mismatch
  run "$CHECKOUT/release.sh" --env dev verify
  [ "$status" -eq 1 ]
  [[ "$output" == *"STALE  bdi/asr (ctn-asr-api): pinned $(pinned dev asr.values.yaml api), a pod runs sha256:0000"* ]]
}

# --- The shim and the old direct form ---------------------------------------------------------------

@test "preview.sh is a shim: one line on stderr, then release.sh with the same arguments and exit status" {
  fake_deploy_repo
  cp "$REPO_ROOT/preview.sh" "$D/"
  git -C "$D" add preview.sh && git -C "$D" -c core.hooksPath=/dev/null commit -q -m "chore: the shim"
  run "$D/release.sh" --env dev deploy --no-version --dry-run --keycloak-only
  release_status=$status
  release_output=$output
  run "$D/preview.sh" --env dev deploy --no-version --dry-run --keycloak-only
  echo "$output"
  [ "$status" -eq "$release_status" ]
  [ "$status" -eq 0 ]
  [ "${lines[0]}" = "preview.sh is now release.sh" ]
  [[ "$output" == *"DRY-RUN: would release: pin-release.sh --env dev"* ]]
  [[ "$release_output" != *"preview.sh is now release.sh"* ]]
  # The line goes to stderr only.
  [[ "$("$D/preview.sh" --env dev deploy --no-version --dry-run --keycloak-only 2>/dev/null)" != *"is now release.sh"* ]]
  # A failing run fails alike.
  run "$D/release.sh" --env bogus deploy
  release_status=$status
  run "$D/preview.sh" --env bogus deploy
  [ "$status" -eq "$release_status" ]
  [ "$status" -eq 2 ]
}

@test "the old direct form release.sh --env tst --from dev is a usage error naming the new form; it runs nothing" {
  fake_deploy_repo
  run "$D/release.sh" --env tst --from dev
  echo "$output"
  [ "$status" -eq 2 ]
  [[ "$output" == *"./release.sh --env tst release --from dev"* ]]
  [[ "$output" == *"pin-release.sh"* ]]
  [ ! -s "$STUB_LOG" ]
}

# --- Promotion names the version ----------------------------------------------------------------------

# Tags <tag> on the digest <env> pins for each named image.
version_tag_pins() { # env tag image...
  local e=$1 t=$2 name
  shift 2
  for name in "$@"; do
    case "$name" in
      api)      acr_put bdi/asr "$t" "$(pinned "$e" asr.values.yaml api)" "$MAIN_SHA" ;;
      frontend) acr_put bdi/asr-frontend "$t" "$(pinned "$e" asr.values.yaml participantPortal)" "$MAIN_SHA" ;;
      admin)    acr_put bdi/asr-admin-portal "$t" "$(pinned "$e" asr.values.yaml adminPortal)" "$MAIN_SHA" ;;
      keycloak) acr_put bdi/keycloak "$t" "$(pinned "$e" keycloak.values.yaml digest)" "$MAIN_SHA" ;;
    esac
  done
}

@test "a promotion whose digests all carry X.Y.Z names vX.Y.Z in the commit subject" {
  version_tag_pins dev 0.9.0 api frontend admin keycloak
  # An image no later version rebuilt carries both versions; the highest shared one is named.
  version_tag_pins dev 0.9.1 api frontend admin keycloak
  version_tag_pins dev 0.9.0-rc1 api
  run "$RELEASE" --env tst --from dev --keycloak --yes
  echo "$output"
  [ "$status" -eq 0 ]
  subject="$(git -C "$FAKE_ORIGIN" log -1 --format=%s main)"
  [[ "$subject" == "chore($DEFAULT_TICKET): release tst v0.9.1 "* ]]
  [[ "$(git -C "$FAKE_ORIGIN" log -1 --format=%B main)" == *"Version: v0.9.1"* ]]
  [[ "$output" != *WARNING* ]]
}

@test "release.sh release --from names the version too" {
  version_tag_pins dev 0.9.0 api frontend admin keycloak
  cp "$REPO_ROOT/release.sh" "$REPO_ROOT/preview-lib.sh" "$REPO_ROOT/pin-release.sh" "$REPO_ROOT/pom.xml" "$CHECKOUT/"
  mkdir -p "$CHECKOUT/scripts/release"
  cp "$REPO_ROOT/scripts/release/release-baseline.sh" "$CHECKOUT/scripts/release/"
  run "$CHECKOUT/release.sh" --env tst release --from dev --keycloak --dry-run
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"chore($DEFAULT_TICKET): release tst v0.9.0 "* ]]
  assert_nothing_pushed
}

@test "a promotion with mixed or missing version tags warns, names the untagged images and keeps the old subject" {
  version_tag_pins dev 0.9.0 api
  version_tag_pins dev 0.9.1 frontend
  run "$RELEASE" --env tst --from dev --keycloak --yes
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"WARNING: the promoted images share no X.Y.Z tag"* ]]
  [[ "$output" == *"bdi/asr@"*": tagged 0.9.0"* ]]
  [[ "$output" == *"bdi/asr-frontend@"*": tagged 0.9.1"* ]]
  [[ "$output" == *"bdi/asr-admin-portal@"*": no X.Y.Z tag (untagged)"* ]]
  [[ "$output" == *"bdi/keycloak@"*": no X.Y.Z tag (untagged)"* ]]
  [ "$(git -C "$FAKE_ORIGIN" log -1 --format=%s main)" = "chore($DEFAULT_TICKET): release tst api, frontend, admin, keycloak" ]
  [[ "$(git -C "$FAKE_ORIGIN" log -1 --format=%B main)" != *"Version:"* ]]
}

# --- deploy --version: refusals before anything is built ----------------------------------------------

# Ticket keys in these tests are built from the prefix in K, so no key literal sits in their text.
K=COMP
key() { echo "$K-$1"; }

# The SBOM generator and the catalog renderer a versioned release runs, as stubs in $D/scripts: the generator
# writes every expected file of the --version it is given into dist/sbom, except the one named by
# FAKE_SBOM_OMIT (a file name), leaves an untracked file at FAKE_STRAY_FILE when set (a build leftover that
# makes the checkout dirty), and exits FAKE_SBOM_STATUS; it also logs the registry credentials it was handed,
# on a line of its own starting "generate-sbom.sh env". The renderer writes its --output. The real
# sbom-version.sh is copied in, since it is what decides whether the checkout is a release.
fake_sbom_scripts() {
  mkdir -p "$D/scripts" "$D/inlandbase/docs/arc42/07-deployment"
  # The catalog's name in a variable: the fixture copy is no document reference, and the doc-link check reads one.
  local catalog=asr-deployable-components-and-sbom.md
  echo "# catalog" >"$D/inlandbase/docs/arc42/07-deployment/$catalog"
  # As in the repository, dist/ is build output and does not make the checkout dirty.
  echo "dist/" >>"$D/.gitignore"
  cat >"$D/scripts/generate-sbom.sh" <<'FAKE'
#!/usr/bin/env bash
echo "generate-sbom.sh $*" >>"$STUB_LOG"
echo "generate-sbom.sh env TRIVY_USERNAME=${TRIVY_USERNAME:-} TRIVY_PASSWORD=${TRIVY_PASSWORD:-} SYFT_REGISTRY_AUTH_AUTHORITY=${SYFT_REGISTRY_AUTH_AUTHORITY:-} SYFT_REGISTRY_AUTH_PASSWORD=${SYFT_REGISTRY_AUTH_PASSWORD:-}" >>"$STUB_LOG"
version=""
while [[ $# -gt 0 ]]; do case "$1" in --version) version="$2"; shift 2 ;; *) shift ;; esac; done
d="$(cd "$(dirname "$0")/.." && pwd)/dist/sbom"
mkdir -p "$d"
put() { [[ "${FAKE_SBOM_OMIT:-}" == "$1" ]] || echo '{"bomFormat":"CycloneDX"}' >"$d/$1"; }
for c in asr-service asr-admin-portal-backend asr-participant-portal-backend keycloak-theme-backend \
  asr-admin-portal-frontend asr-participant-portal-frontend keycloak-theme-frontend; do put "$c-$version.cdx.json"; done
for c in keycloak-iam-container asr-service-container asr-participant-portal-container asr-admin-portal-container; do
  put "$c-$version.cdx.json"; put "$c-$version.vuln.json"
done
put manifest.json
[[ -z "${FAKE_STRAY_FILE:-}" ]] || echo stray >"$FAKE_STRAY_FILE"
exit "${FAKE_SBOM_STATUS:-0}"
FAKE
  cat >"$D/scripts/render-deployable-doc.sh" <<'FAKE'
#!/usr/bin/env bash
echo "render-deployable-doc.sh $*" >>"$STUB_LOG"
while [[ $# -gt 0 ]]; do case "$1" in --output) out="$2"; shift 2 ;; *) shift ;; esac; done
mkdir -p "$(dirname "$out")"
echo pdf >"$out"
exit "${FAKE_RENDER_STATUS:-0}"
FAKE
  chmod +x "$D/scripts/generate-sbom.sh" "$D/scripts/render-deployable-doc.sh"
  cp "$REPO_ROOT/scripts/sbom-version.sh" "$D/scripts/"
}

# fake_deploy_repo plus what a versioned release reads: ctn-deploy/ with the fixture's pins (dev pins
# digests 2001 to 2004), the release-notes script, and a fake pin-release.sh that, sourced, defines
# the real functions. Three commits with keys follow (from NOTES_BASE on); all of it is on origin/main.
fake_versioned_repo() {
  fake_deploy_repo
  cp -R "$REPO_ROOT/ctn-deploy" "$D/"
  fixture_pins "$D"
  mkdir -p "$D/scripts/release"
  cp "$REPO_ROOT/scripts/release/release-notes.sh" "$D/scripts/release/"
  export REAL_PIN_RELEASE="$REPO_ROOT/pin-release.sh"
  cat >"$D/pin-release.sh" <<'FAKE'
#!/usr/bin/env bash
# Fake pin-release.sh: run, it records its arguments; sourced, it defines the real functions.
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then echo "pin-release.sh $*" >>"$STUB_LOG"; exit "${FAKE_RELEASE_STATUS:-0}"; fi
# shellcheck disable=SC1090
source "$REAL_PIN_RELEASE"
FAKE
  fake_sbom_scripts
  git -C "$D" add -A && git -C "$D" -c core.hooksPath=/dev/null commit -q -m "chore: pins and notes"
  NOTES_BASE="$(git -C "$D" rev-parse HEAD)"
  local n
  for n in 12 3 12; do
    echo "$n" >>"$D/work.txt"
    git -C "$D" add work.txt && git -C "$D" -c core.hooksPath=/dev/null commit -q -m "feat($(key "$n")): work $n"
  done
  git -C "$D" push -q origin main
  git -C "$D" fetch -q origin
}

# No v* tag locally ($1) or on origin ($2) beyond the ones the test made (space-terminated lists, may
# be empty); no GitHub Release; no ACR import.
assert_no_version_made() { # local-tags origin-tags
  [ "$(git -C "$D" tag -l 'v*' | tr '\n' ' ')" = "${1:-}" ]
  [ "$(git -C "$D" ls-remote --tags --refs origin 'refs/tags/v*' | sed 's#.*refs/tags/##' | tr '\n' ' ')" = "${2:-}" ]
  ! grep -q '^gh ' "$STUB_LOG" || false
  ! grep -q '^az acr import' "$STUB_LOG" || false
}

versioned_deploy() { # extra flags...
  run "$D/release.sh" --env dev deploy --yes "$@"
  echo "$output"
}

@test "deploy --version refuses a malformed version, with the next patch and minor as suggestions" {
  fake_versioned_repo
  for v in v0.9.0 0.9 0.9.0-rc1 1.02.0; do
    versioned_deploy --version "$v" --notes-since "$NOTES_BASE"
    [ "$status" -eq 1 ]
    [[ "$output" == *"--version $v is not MAJOR.MINOR.PATCH"* ]]
    [[ "$output" == *"suggestions: next patch 0.0.1, next minor 0.1.0"* ]]
  done
  assert_nothing_built
  assert_no_version_made
}

@test "deploy --version refuses a version whose tag exists locally" {
  fake_versioned_repo
  git -C "$D" tag -a v0.9.0 -m "made by hand" "$NOTES_BASE"
  versioned_deploy --version 0.9.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"the tag v0.9.0 exists locally"* ]]
  [[ "$output" == *"suggestions: next patch 0.9.1, next minor 0.10.0"* ]]
  assert_nothing_built
  # The tag is still where the test put it.
  [ "$(git -C "$D" rev-parse 'v0.9.0^{commit}')" = "$NOTES_BASE" ]
  assert_no_version_made "v0.9.0 "
}

@test "deploy --version refuses a version whose tag exists on origin" {
  fake_versioned_repo
  git -C "$D" tag -a v0.9.0 -m "made by someone else" "$NOTES_BASE"
  git -C "$D" push -q origin refs/tags/v0.9.0
  git -C "$D" tag -d v0.9.0 >/dev/null
  versioned_deploy --version 0.9.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"the tag v0.9.0 exists on origin"* ]]
  assert_nothing_built
  assert_no_version_made "" "v0.9.0 "
}

@test "deploy --version refuses a version not higher than the highest v* tag" {
  fake_versioned_repo
  git -C "$D" tag -a v0.9.0 -m "earlier" "$NOTES_BASE"
  git -C "$D" push -q origin refs/tags/v0.9.0
  versioned_deploy --version 0.8.5
  [ "$status" -eq 1 ]
  [[ "$output" == *"0.8.5 is not higher than the highest tag v0.9.0"* ]]
  [[ "$output" == *"suggestions: next patch 0.9.1, next minor 0.10.0"* ]]
  assert_nothing_built
  assert_no_version_made "v0.9.0 " "v0.9.0 "
}

@test "deploy --version refuses a dirty build" {
  fake_versioned_repo
  echo "scratch" >"$D/untracked.txt"
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"--version 0.9.0 takes only a build of a clean commit on origin/main; nothing built"* ]]
  [[ "$output" == *"the working tree is not clean"*"untracked.txt"* ]]
  assert_nothing_built
  assert_no_version_made
}

@test "deploy --version refuses a build not on origin/main" {
  fake_versioned_repo
  echo "branch work" >"$D/branch.txt"
  git -C "$D" add branch.txt && git -C "$D" -c core.hooksPath=/dev/null commit -q -m "feat: branch work"
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"--version 0.9.0 takes only a build of a clean commit on origin/main"* ]]
  [[ "$output" == *"is not on origin/main"* ]]
  assert_nothing_built
  assert_no_version_made
}

@test "deploy refuses --version together with --no-version" {
  fake_versioned_repo
  versioned_deploy --version 0.9.0 --no-version --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"--version and --no-version exclude each other"* ]]
  assert_nothing_built
  assert_no_version_made
  [ ! -s "$STUB_LOG" ]
}

@test "deploy refuses a build with neither --version nor --no-version" {
  fake_versioned_repo
  versioned_deploy
  [ "$status" -eq 1 ]
  [[ "$output" == *"deploy needs --version X.Y.Z (a versioned release to dev) or --no-version"* ]]
  assert_nothing_built
  assert_no_version_made
  [ ! -s "$STUB_LOG" ]
}

@test "deploy --version refuses --notes-since while a v* tag exists" {
  fake_versioned_repo
  git -C "$D" tag -a v0.9.0 -m "earlier" "$NOTES_BASE"
  git -C "$D" push -q origin refs/tags/v0.9.0
  versioned_deploy --version 0.9.1 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"--notes-since is only for the first version; the notes of 0.9.1 start at v0.9.0"* ]]
  assert_nothing_built
  assert_no_version_made "v0.9.0 " "v0.9.0 "
}

@test "deploy --version refuses the first version without --notes-since" {
  fake_versioned_repo
  versioned_deploy --version 0.9.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"no v* tag exists yet, so the first version needs --notes-since <commit-ish>"* ]]
  assert_nothing_built
  assert_no_version_made
}

@test "deploy --version refuses another environment than dev, and a version tag already in ACR" {
  fake_versioned_repo
  run "$D/release.sh" --env tst deploy --yes --version 0.9.0 --notes-since "$NOTES_BASE"
  echo "$output"
  [ "$status" -eq 2 ]
  [[ "$output" == *"deploy builds only to dev, the first rung; tst takes only a promotion from dev"* ]]
  export FAKE_ACR_TAGS="bdi/keycloak:0.9.0"
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi/keycloak:0.9.0 already exists in cnclbdidashacr"* ]]
  assert_nothing_built
  assert_no_version_made
}

@test "deploy --version refuses, before building, a machine that cannot scan the images for the container SBOMs" {
  fake_versioned_repo
  export FAKE_SCANNERS=""
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"no Trivy for the container vulnerability scan: install trivy, or start Docker or Podman"* ]]
  assert_nothing_built
  assert_no_version_made

  # Syft alone makes SBOMs but cannot scan for vulnerabilities, which the release is gated on.
  : >"$STUB_LOG"
  export FAKE_SCANNERS="syft"
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"no Trivy for the container vulnerability scan"* ]]
  assert_nothing_built
  assert_no_version_made

  # Docker running, but az cannot log it in to the registry.
  : >"$STUB_LOG"
  export FAKE_SCANNERS="docker" FAKE_ACR_LOGIN_STATUS=1
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"Docker could not be logged in to cnclbdidashacr (az acr login --name cnclbdidashacr)"* ]]
  [[ "$output" != *"no Trivy for the container vulnerability scan"* ]]
  assert_nothing_built
  assert_no_version_made

  # Trivy without Docker: az must at least hand out a registry token.
  : >"$STUB_LOG"
  export FAKE_SCANNERS="trivy"
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"no registry token for cnclbdidashacr (az acr login --expose-token)"* ]]
  assert_nothing_built
  assert_no_version_made
}

@test "deploy --version with Docker running logs Docker in to ACR before anything is built" {
  fake_versioned_repo
  export FAKE_SCANNERS="docker"
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  login="$(grep -n '^az acr login --name cnclbdidashacr$' "$STUB_LOG" | head -1 | cut -d: -f1)"
  build="$(grep -nE '^mvn |acr build' "$STUB_LOG" | head -1 | cut -d: -f1)"
  [ -n "$login" ] && [ -n "$build" ] && [ "$login" -lt "$build" ]
}

@test "deploy --version without Docker hands the ACR token to Trivy and Syft for the scan, and to nothing after it" {
  fake_versioned_repo
  export FAKE_SCANNERS="trivy"
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  grep -qx 'az acr login --name cnclbdidashacr --expose-token --query accessToken --output tsv' "$STUB_LOG"
  grep -qx 'generate-sbom.sh env TRIVY_USERNAME=00000000-0000-0000-0000-000000000000 TRIVY_PASSWORD=fake-acr-token SYFT_REGISTRY_AUTH_AUTHORITY=cnclbdidashacr.azurecr.io SYFT_REGISTRY_AUTH_PASSWORD=fake-acr-token' "$STUB_LOG"
  # Trivy scans here, so Podman is not logged in.
  ! grep -q '^podman login' "$STUB_LOG" || false
}

@test "deploy --version with only Podman and no Docker logs Podman in to ACR with the token before the scan" {
  fake_versioned_repo
  export FAKE_SCANNERS="podman"
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  login="$(grep -n '^podman login --username 00000000-0000-0000-0000-000000000000 --password-stdin cnclbdidashacr.azurecr.io$' "$STUB_LOG" | head -1 | cut -d: -f1)"
  scan="$(grep -n '^generate-sbom.sh --version' "$STUB_LOG" | head -1 | cut -d: -f1)"
  [ -n "$login" ] && [ -n "$scan" ] && [ "$login" -lt "$scan" ]
}

@test "deploy --version with Syft and Podman, no Docker or Trivy, logs Podman in: it runs Trivy for the vulnerability scan" {
  fake_versioned_repo
  export FAKE_SCANNERS="syft podman"
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  login="$(grep -n '^podman login --username 00000000-0000-0000-0000-000000000000 --password-stdin cnclbdidashacr.azurecr.io$' "$STUB_LOG" | head -1 | cut -d: -f1)"
  scan="$(grep -n '^generate-sbom.sh --version' "$STUB_LOG" | head -1 | cut -d: -f1)"
  [ -n "$login" ] && [ -n "$scan" ] && [ "$login" -lt "$scan" ]
}

@test "deploy --version with Docker running hands the scan no token: Docker's own ACR login serves it" {
  fake_versioned_repo
  export FAKE_SCANNERS="docker"
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  grep -qx 'generate-sbom.sh env TRIVY_USERNAME= TRIVY_PASSWORD= SYFT_REGISTRY_AUTH_AUTHORITY= SYFT_REGISTRY_AUTH_PASSWORD=' "$STUB_LOG"
  ! grep -q -- '--expose-token --query' "$STUB_LOG" || false
}

@test "deploy --version: no ACR token at scan time stops the run before the scan, with no tag" {
  fake_versioned_repo
  export FAKE_SCANNERS="trivy" FAKE_ACR_TOKEN=""
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"the images cannot be scanned for their SBOMs: no registry token for cnclbdidashacr (az acr login --expose-token); no tag is made"* ]]
  ! grep -q '^generate-sbom.sh' "$STUB_LOG" || false
  assert_no_version_made
}

# --- deploy --version: tagging after the verified release ---------------------------------------------

@test "deploy --version: build, release, then the annotated tag, its push, the GitHub Release and four ACR tags" {
  fake_versioned_repo
  built="$(git -C "$D" rev-parse HEAD)"
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  # The annotated tag sits on the built commit, locally and on origin, and holds the notes.
  [ "$(git -C "$D" cat-file -t v0.9.0)" = tag ]
  [ "$(git -C "$D" rev-parse 'v0.9.0^{commit}')" = "$built" ]
  [ "$(git -C "$D" ls-remote --tags origin refs/tags/v0.9.0 | cut -f1)" = "$(git -C "$D" rev-parse v0.9.0)" ]
  expected="$(printf '%s\n' "v0.9.0 ($(git -C "$D" rev-parse --short "$built"))" "$(key 3)" "$(key 12)")"
  [ "$(git -C "$D" tag -l --format='%(contents)' v0.9.0 | sed '/^$/d')" = "$expected" ]
  # The release came first, then the GitHub Release, then the four imports, from dev's pins.
  rel="$(grep -n '^pin-release.sh --env dev ' "$STUB_LOG" | cut -d: -f1)"
  ghl="$(grep -n '^gh release create v0.9.0 --verify-tag --title v0.9.0 --notes-file ' "$STUB_LOG" | cut -d: -f1)"
  [ -n "$rel" ] && [ -n "$ghl" ] && [ "$rel" -lt "$ghl" ]
  [ "$(grep -c '^az acr import ' "$STUB_LOG")" -eq 4 ]
  first_import="$(grep -n '^az acr import ' "$STUB_LOG" | head -1 | cut -d: -f1)"
  [ "$ghl" -lt "$first_import" ]
  grep -qx "az acr import --name cnclbdidashacr --source cnclbdidashacr.azurecr.io/bdi/asr@$(digest 2001) --image bdi/asr:0.9.0" "$STUB_LOG"
  grep -qx "az acr import --name cnclbdidashacr --source cnclbdidashacr.azurecr.io/bdi/asr-frontend@$(digest 2002) --image bdi/asr-frontend:0.9.0" "$STUB_LOG"
  grep -qx "az acr import --name cnclbdidashacr --source cnclbdidashacr.azurecr.io/bdi/asr-admin-portal@$(digest 2003) --image bdi/asr-admin-portal:0.9.0" "$STUB_LOG"
  grep -qx "az acr import --name cnclbdidashacr --source cnclbdidashacr.azurecr.io/bdi/keycloak@$(digest 2004) --image bdi/keycloak:0.9.0" "$STUB_LOG"
  ! grep -q -- '--force' "$STUB_LOG" || false
  [[ "$output" == *"DEV deploy released and verified"* ]]

  # The next version takes its notes from v0.9.0 on, without --notes-since. Its change is in an
  # image input, so the unchanged-images check lets it through.
  mkdir -p "$D/asr-service/src/main"
  echo 100 >>"$D/asr-service/src/main/work.txt"
  git -C "$D" add asr-service && git -C "$D" -c core.hooksPath=/dev/null commit -q -m "fix($(key 100)): after 0.9.0"
  git -C "$D" push -q origin main
  versioned_deploy --version 0.9.1
  [ "$status" -eq 0 ]
  [ "$(git -C "$D" tag -l --format='%(contents)' v0.9.1 | sed '/^$/d' | sed 1d)" = "$(key 100)" ]
  [ "$(git -C "$D" rev-parse 'v0.9.0^{commit}')" = "$built" ]
}

# v0.9.0 on HEAD, locally and on origin, then one commit per path given (relative to $D), pushed.
released_then_changed() { # path...
  git -C "$D" tag -a v0.9.0 -m "earlier" HEAD
  git -C "$D" push -q origin refs/tags/v0.9.0
  local f
  for f in "$@"; do
    mkdir -p "$(dirname "$D/$f")"
    echo change >>"$D/$f"
    git -C "$D" add "$f" && git -C "$D" -c core.hooksPath=/dev/null commit -q -m "chore($(key 200)): touch $f"
  done
  git -C "$D" push -q origin main
}

@test "deploy --version refuses a version when no image input changed since the previous tag, naming --force" {
  fake_versioned_repo
  released_then_changed charts/bdi-asr/values.yaml ctn-deploy/envs/dev/notes.txt RELEASE.md
  versioned_deploy --version 0.9.1
  [ "$status" -eq 1 ]
  [[ "$output" == *"nothing an image is built from changed since v0.9.0"*"--force releases it anyway"* ]]
  assert_nothing_built
  assert_no_version_made "v0.9.0 " "v0.9.0 "
}

@test "deploy --version: tests and Markdown inside an image module are no image input" {
  fake_versioned_repo
  released_then_changed asr-service/src/test/java/SomeTest.java asr-admin-portal/README.md \
    asr-admin-portal/src/main/webui/src/__tests__/some.spec.ts \
    asr-participant-portal/src/main/webui/src/views/__tests__/helper.ts \
    bdi-core/portal-shared/src/lib/other.spec.ts
  versioned_deploy --version 0.9.1
  [ "$status" -eq 1 ]
  [[ "$output" == *"nothing an image is built from changed since v0.9.0"* ]]
  assert_nothing_built
}

@test "deploy --version --dry-run reports the unchanged-images refusal and builds nothing" {
  fake_versioned_repo
  released_then_changed charts/bdi-asr/values.yaml
  versioned_deploy --version 0.9.1 --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"DRY-RUN: a real run would refuse --version 0.9.1"* ]]
  [[ "$output" == *"nothing an image is built from changed since v0.9.0"* ]]
  assert_nothing_built
  assert_no_version_made "v0.9.0 " "v0.9.0 "
}

@test "deploy --version warns, and does not refuse, when the previous tag is only on origin" {
  fake_versioned_repo
  released_then_changed charts/bdi-asr/values.yaml
  git -C "$D" tag -d v0.9.0 >/dev/null
  versioned_deploy --version 0.9.1 --dry-run
  # The release notes still need the tag locally, so the run ends there (status 1); what this test
  # pins is that the unchanged-images check warns instead of refusing.
  [[ "$output" == *"WARNING: v0.9.0 is on origin but not in this checkout"* ]]
  [[ "$output" != *"nothing an image is built from changed"* ]]
  [[ "$output" != *"a real run would refuse"* ]]
  assert_nothing_built
}

@test "deploy --version --force releases although no image input changed" {
  fake_versioned_repo
  released_then_changed charts/bdi-asr/values.yaml
  versioned_deploy --version 0.9.1 --force
  [ "$status" -eq 0 ]
  [[ "$output" != *"nothing an image is built from changed"* ]]
  [ "$(git -C "$D" ls-remote --tags --refs origin 'refs/tags/v*' | sed 's#.*refs/tags/##' | tr '\n' ' ')" = "v0.9.0 v0.9.1 " ]
  # --force is release.sh's own: it reaches no tag, push or import.
  ! grep -q -- '--force' "$STUB_LOG" || false
}

@test "deploy --force without --version is a usage error; nothing built" {
  fake_versioned_repo
  versioned_deploy --no-version --force
  [ "$status" -eq 1 ]
  [[ "$output" == *"--force overrides the unchanged-images check of a --version release"* ]]
  assert_nothing_built
  [ ! -s "$STUB_LOG" ]
}

@test "deploy --version: a failed dev release leaves no git tag, no GitHub Release and no ACR tag" {
  fake_versioned_repo
  export FAKE_RELEASE_STATUS=1
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"DEV release FAILED"* ]]
  grep -q '^pin-release.sh --env dev ' "$STUB_LOG"
  assert_no_version_made
}

@test "deploy --version: a failed gh release create names which of the three exist and deletes nothing" {
  fake_versioned_repo
  export FAKE_GH_STATUS=1
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"gh release create v0.9.0 failed"* ]]
  [[ "$output" == *"git tag v0.9.0:        created on "*" and pushed to origin"* ]]
  [[ "$output" == *"GitHub Release v0.9.0: NOT created"* ]]
  [[ "$output" == *"bdi/asr:0.9.0 NOT tagged"*"bdi/keycloak:0.9.0 NOT tagged"* ]]
  # The tag is pushed, so the Jira step it never reached is owed: the report names its retry.
  [[ "$output" == *"Jira Fix Version:        not attempted; once the rest exists, run: ./release.sh jira-versions v0.9.0"* ]]
  ! grep -q '^az acr import' "$STUB_LOG" || false
  # The tag stays, locally and on origin.
  [ "$(git -C "$D" tag -l 'v*')" = v0.9.0 ]
  [ "$(git -C "$D" ls-remote --tags --refs origin 'refs/tags/v*' | sed 's#.*refs/tags/##')" = v0.9.0 ]
}

@test "deploy --version --dry-run prints the notes and what it would tag, and tags nothing" {
  fake_versioned_repo
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE" --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"v0.9.0 ($(git -C "$D" rev-parse --short HEAD))"*"$(key 3)"*"$(key 12)"* ]]
  [[ "$output" == *"DRY-RUN: after the verified release, would tag v0.9.0 on $(git -C "$D" rev-parse HEAD)"* ]]
  assert_no_version_made
}

# --- The SBOM set of a version ---------------------------------------------------------------------------

SBOM_FILES_090="asr-service-0.9.0.cdx.json asr-admin-portal-backend-0.9.0.cdx.json asr-participant-portal-backend-0.9.0.cdx.json
keycloak-theme-backend-0.9.0.cdx.json asr-admin-portal-frontend-0.9.0.cdx.json asr-participant-portal-frontend-0.9.0.cdx.json
keycloak-theme-frontend-0.9.0.cdx.json keycloak-iam-container-0.9.0.cdx.json asr-service-container-0.9.0.cdx.json
asr-participant-portal-container-0.9.0.cdx.json asr-admin-portal-container-0.9.0.cdx.json keycloak-iam-container-0.9.0.vuln.json
asr-service-container-0.9.0.vuln.json asr-participant-portal-container-0.9.0.vuln.json asr-admin-portal-container-0.9.0.vuln.json
manifest.json"

@test "deploy --version generates the SBOMs from origin/main's pins before the tag and uploads them with manifest.json and the attestation PDF" {
  fake_versioned_repo
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  grep -q '^generate-sbom.sh --version 0.9.0 --pins-ref origin/main$' "$STUB_LOG"
  grep -q '^render-deployable-doc.sh --input .*asr-deployable-components-and-sbom.md --sync --output .*/dist/bdi-asr-deployable-components-and-sbom.pdf$' "$STUB_LOG"
  upload="$(grep '^gh release upload v0.9.0 ' "$STUB_LOG")"
  [ "$(grep -c '^gh release upload' "$STUB_LOG")" = "1" ]
  for f in $SBOM_FILES_090 bdi-asr-deployable-components-and-sbom.pdf; do
    [[ "$upload" == *"/$f"* ]] || { echo "not uploaded: $f"; false; }
  done
  [[ "$output" == *"Expected SBOMs:          none missing"* ]]
  [[ "$output" == *"Attestation PDF:         rendered"* ]]
  # The SBOMs exist before the tag does: generation is logged ahead of the GitHub Release.
  [ "$(grep -n '^generate-sbom.sh' "$STUB_LOG" | head -1 | cut -d: -f1)" -lt "$(grep -n '^gh release create' "$STUB_LOG" | head -1 | cut -d: -f1)" ]
}

@test "deploy --version: an expected SBOM missing after generation is named, and no tag, GitHub Release or ACR tag follows" {
  fake_versioned_repo
  export FAKE_SBOM_OMIT=asr-admin-portal-container-0.9.0.cdx.json
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"the SBOM set of v0.9.0 is incomplete"* ]]
  [[ "$output" == *"missing: asr-admin-portal-container-0.9.0.cdx.json"* ]]
  [[ "$output" == *"git tag v0.9.0:        NOT created"* ]]
  [[ "$output" == *"GitHub Release v0.9.0: NOT created"* ]]
  assert_no_version_made
}

@test "deploy --version: a failing SBOM generator stops the run before the tag" {
  fake_versioned_repo
  export FAKE_SBOM_STATUS=1
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"generate-sbom.sh failed (status 1)"* ]]
  assert_no_version_made
}

@test "deploy --version: a release without the SBOM generator is refused, not tagged without SBOMs" {
  fake_versioned_repo
  git -C "$D" rm -q scripts/generate-sbom.sh
  git -C "$D" -c core.hooksPath=/dev/null commit -q -m "chore: no generator"
  git -C "$D" push -q origin main
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"generate-sbom.sh is missing or not executable"* ]]
  [[ "$output" == *"missing: "* ]]
  assert_no_version_made
}

@test "deploy --version: a checkout left dirty by the build renders no attestation, since it would carry the DRAFT watermark" {
  fake_versioned_repo
  export FAKE_STRAY_FILE="$D/build-leftover.txt"
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Attestation PDF:         NOT rendered"* ]]
  [[ "$output" == *"the checkout is not a clean checkout of v0.9.0 (state: 0.9.0+0.dirty draft)"* ]]
  ! grep -q '^render-deployable-doc.sh' "$STUB_LOG" || false
  upload="$(grep '^gh release upload v0.9.0 ' "$STUB_LOG")"
  [[ "$upload" != *".pdf"* ]]
}

@test "deploy --version: a catalog that cannot be rendered leaves the release without the PDF and says so" {
  fake_versioned_repo
  export FAKE_RENDER_STATUS=1
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Attestation PDF:         NOT rendered"* ]]
  upload="$(grep '^gh release upload v0.9.0 ' "$STUB_LOG")"
  [[ "$upload" != *".pdf"* ]]
}

@test "deploy --version: a catalog that cannot be copied to render from still ends with the ACR tags and the report" {
  fake_versioned_repo
  git -C "$D" rm -q inlandbase/docs/arc42/07-deployment/asr-deployable-components-and-sbom.md
  git -C "$D" -c core.hooksPath=/dev/null commit -q -m "chore: no catalog"
  git -C "$D" push -q origin main
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"no copy of inlandbase/docs/arc42/07-deployment/asr-deployable-components-and-sbom.md could be made to render from"* ]]
  [[ "$output" == *"Attestation PDF:         NOT rendered"* ]]
  [ "$(grep -c '^az acr import ' "$STUB_LOG")" -eq 4 ]
  [[ "$output" == *"bdi/keycloak:0.9.0 tagged"* ]]
}

@test "deploy --version --dry-run says which SBOMs it would generate and what it would upload" {
  fake_versioned_repo
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE" --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"would generate the SBOMs: scripts/generate-sbom.sh --version 0.9.0 --pins-ref origin/main"* ]]
  for f in $SBOM_FILES_090; do
    [[ "$output" == *"$f"* ]] || { echo "not listed: $f"; false; }
  done
  [[ "$output" == *"would render the attestation PDF and upload every SBOM and vulnerability file"* ]]
  ! grep -q '^generate-sbom.sh' "$STUB_LOG" || false
  assert_no_version_made
}

@test "the SBOMs release.sh expects are the ones generate-sbom.sh makes, in both directions" {
  # release.sh's own constants, not a copy of them
  expected="$(grep -E '^SBOM_(COMPONENTS|CONTAINERS)=' "$REPO_ROOT/release.sh" | sed -E 's/^[A-Z_]+="//; s/"$//' | tr ' ' '\n' | sort -u)"
  [ -n "$expected" ]
  # the component names generate-sbom.sh records: the second argument of each generator call
  made="$(grep -E '^[[:space:]]*(generate_maven_sbom|generate_npm_sbom|scan_deployed_image) "' "$REPO_ROOT/scripts/generate-sbom.sh" \
    | sed -E 's/^[^"]*"[^"]*" +"([^"]*)".*/\1/' | sort -u)"
  [ -n "$made" ]
  for n in $expected; do
    grep -qx "$n" <<<"$made" || { echo "release.sh expects $n, generate-sbom.sh never makes it"; false; }
  done
  for n in $made; do
    # visibility-dashboard-frontend is covered by the componentStatus check, not by the constant list
    [[ "$n" == visibility-dashboard-frontend ]] && continue
    grep -qx "$n" <<<"$expected" || { echo "generate-sbom.sh makes $n, release.sh does not expect it"; false; }
  done
}

@test "a component the manifest records as missing is named in the version report even when it is not in the expected set" {
  fake_versioned_repo
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  mkdir -p "$D/dist/sbom"
  printf '{"componentStatus":[{"component":"visibility-dashboard-frontend","file":"visibility-dashboard-frontend-0.9.0.cdx.json","status":"missing"}]}' >"$D/dist/sbom/manifest.json"
  run bash -c 'REPO_ROOT="$1"; VERSION=0.9.0; SBOM_DIR="$1/dist/sbom"; SBOM_COMPONENTS=""; SBOM_CONTAINERS=""; eval "$(sed -n "/^sbom_missing_files()/,/^}/p" "$1/release.sh")"; sbom_missing_files' _ "$D"
  [[ "$output" == *"visibility-dashboard-frontend-0.9.0.cdx.json"* ]]
}

@test "a manifest jq cannot read makes the SBOM set incomplete instead of hiding what it records as missing" {
  mkdir -p "$BATS_TEST_TMPDIR/sbom"
  printf '{"componentStatus":[{"component":"visibility-dash' >"$BATS_TEST_TMPDIR/sbom/manifest.json"
  run bash -c 'VERSION=0.9.0; SBOM_DIR="$2"; SBOM_COMPONENTS=""; SBOM_CONTAINERS=""; eval "$(sed -n "/^sbom_missing_files()/,/^}/p" "$1/release.sh")"; sbom_missing_files' _ "$REPO_ROOT" "$BATS_TEST_TMPDIR/sbom"
  [ "$status" -eq 0 ]
  [ "$output" = "manifest.json (unreadable)" ]
}

# --- deploy --version: the Jira version and its Fix Version ----------------------------------------------

# A fake Jira (release-stubs/curl) holding the versions given as $1 (JSON array, default none), and the
# credentials that make the step run. Tickets are added with jira_issue.
jira_fake() { # [versions json]
  export FAKE_JIRA="$BATS_TEST_TMPDIR/jira"
  mkdir -p "$FAKE_JIRA"
  printf '%s\n' "${1:-[]}" >"$FAKE_JIRA/versions.json"
  export JIRA_BASE_URL=https://jira.example.invalid JIRA_EMAIL=release@example.invalid JIRA_API_TOKEN=not-a-real-token
}

jira_issue() { # key fix-version-name...  (a ticket of the fake Jira and its Fix Versions)
  local key=$1 names
  shift
  names="$(printf '%s\n' "$@" | jq -R '{name: .}' | jq -sc .)"
  [[ $# -gt 0 ]] || names='[]'
  printf '{"fields":{"fixVersions":%s}}\n' "$names" >"$FAKE_JIRA/issue-$key.json"
}

jira_fix_versions() { # key -> its Fix Version names, one line, comma-separated
  jq -r '[.fields.fixVersions[].name] | join(",")' "$FAKE_JIRA/issue-$1.json"
}

# The release notes of fake_versioned_repo name the keys 3 and 12.
jira_two_tickets() { # fix versions of key 3, then those of key 12 (comma-separated, may be empty)
  local IFS=,
  # shellcheck disable=SC2086 # the split is the point
  jira_issue "$(key 3)" $1
  # shellcheck disable=SC2086
  jira_issue "$(key 12)" $2
}

jira_writes() { grep -c -- '--request \(POST\|PUT\) ' "$STUB_LOG" || true; }

@test "deploy --version: Jira version X.Y.Z is created as released, after the GitHub Release" {
  fake_versioned_repo
  jira_fake
  jira_two_tickets 1.0 1.0
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  ghl="$(grep -n '^gh release create v0.9.0 ' "$STUB_LOG" | cut -d: -f1)"
  post="$(grep -n -- '--request POST .*rest/api/3/version$' "$STUB_LOG" | cut -d: -f1)"
  [ -n "$ghl" ] && [ -n "$post" ] && [ "$ghl" -lt "$post" ]
  sed -n "${post}p" "$STUB_LOG" | grep -qF -- "--data {\"name\":\"0.9.0\",\"project\":\"COMP\",\"released\":true,\"releaseDate\":\"$(date +%Y-%m-%d)\"}"
  [ "$(jq -r '.[] | select(.name == "0.9.0") | .released' "$FAKE_JIRA/versions.json")" = true ]
  [[ "$output" == *"Jira version 0.9.0 created and released in COMP"* ]]
  [[ "$output" == *"Jira Fix Version:        version 0.9.0 in COMP; Fix Version on 2 ticket(s)"* ]]
}

@test "deploy --version: an existing unreleased Jira version, a planned milestone, is used but never released" {
  fake_versioned_repo
  # COMP's 1.0 milestone is a planned version 1.0.0: a release of 1.0.0 to dev must not close it.
  jira_fake '[{"id":"v7","name":"1.0.0","released":false}]'
  jira_two_tickets 1.0.0 ""
  versioned_deploy --version 1.0.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  ! grep -q -- '--request \(POST\|PUT\) .*rest/api/3/version' "$STUB_LOG" || false
  [ "$(jq -r '.[0].released' "$FAKE_JIRA/versions.json")" = false ]
  [ "$(jq length "$FAKE_JIRA/versions.json")" -eq 1 ]
  [[ "$output" == *"NOTE Jira version 1.0.0 exists in COMP unreleased (a planned version): left unreleased"* ]]
  [[ "$output" == *"Jira Fix Version:        version 1.0.0 in COMP (planned, left unreleased); Fix Version on 1 ticket(s), 1 left as they were"* ]]
  [ "$(jira_fix_versions "$(key 3)")" = "1.0.0" ]
  [ "$(jira_fix_versions "$(key 12)")" = "1.0.0" ]
}

@test "deploy --version: a Jira version that is already released is not written again" {
  fake_versioned_repo
  jira_fake '[{"id":"v7","name":"0.9.0","released":true}]'
  jira_two_tickets 0.9.0 0.9.0
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  [ "$(jira_writes)" -eq 0 ]
  [[ "$output" == *"Jira version 0.9.0 already released in COMP"* ]]
}

@test "deploy --version: the release notes' tickets get the version added, add-only, beside any other release version" {
  fake_versioned_repo
  jira_fake
  jira_two_tickets 1.0 0.8.1,1.1.0
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  # Key 3 had only 1.0: one PUT, an add by name, no fields set; 1.0 is still there.
  [ "$(grep -c -- "--request PUT .*rest/api/3/issue/$(key 3)\$" "$STUB_LOG")" -eq 1 ]
  grep -- "--request PUT .*rest/api/3/issue/$(key 3)\$" "$STUB_LOG" | grep -qF -- '--data {"update":{"fixVersions":[{"add":{"name":"0.9.0"}}]}}'
  [ "$(grep -- "--request PUT .*rest/api/3/issue/$(key 3)\$" "$STUB_LOG" | grep -c '"fields"')" -eq 0 ]
  [ "$(jira_fix_versions "$(key 3)")" = "1.0,0.9.0" ]
  # Key 12 shipped in 0.8.1 and is planned for 1.1.0: it is in these notes too, so it gets 0.9.0 beside both.
  [ "$(grep -c -- "--request PUT .*rest/api/3/issue/$(key 12)\$" "$STUB_LOG")" -eq 1 ]
  [ "$(jira_fix_versions "$(key 12)")" = "0.8.1,1.1.0,0.9.0" ]
  # No ticket outside the notes was read or written: one read and one write each.
  [ "$(grep -c 'rest/api/3/issue/' "$STUB_LOG" | tr -d ' ')" -eq 4 ]
}

@test "deploy --version --dry-run lists the planned Jira changes and makes none" {
  fake_versioned_repo
  jira_fake
  jira_two_tickets 1.0 0.8.1
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE" --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"DRY-RUN: would create Jira version 0.9.0 in COMP as released ($(date +%Y-%m-%d))"* ]]
  [[ "$output" == *"DRY-RUN: would add Fix Version 0.9.0 to $(key 3)"* ]]
  [[ "$output" == *"DRY-RUN: would add Fix Version 0.9.0 to $(key 12)"* ]]
  [ "$(jira_writes)" -eq 0 ]
  [ "$(jq length "$FAKE_JIRA/versions.json")" -eq 0 ]
  [ "$(jira_fix_versions "$(key 3)")" = "1.0" ]
  assert_no_version_made
}

@test "deploy --version --dry-run without a Jira token says the step would be skipped, and calls nothing" {
  fake_versioned_repo
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE" --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"DRY-RUN: the Jira step would be skipped"* ]]
  [[ "$output" == *"$(key 3) $(key 12)"* ]]
  ! grep -q '^curl ' "$STUB_LOG" || false
}

@test "jira-versions vX.Y.Z after a successful release changes nothing in Jira" {
  fake_versioned_repo
  jira_fake
  jira_two_tickets 1.0 1.0
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  state="$(cat "$FAKE_JIRA"/*.json)"
  : >"$STUB_LOG"
  run "$D/release.sh" jira-versions v0.9.0
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(jira_writes)" -eq 0 ]
  grep -q -- '--request GET .*project/COMP/versions$' "$STUB_LOG"
  [ "$(cat "$FAKE_JIRA"/*.json)" = "$state" ]
  [ "$(jira_fix_versions "$(key 3)")" = "1.0,0.9.0" ]
}

@test "jira-versions vX.Y.Z dates a Jira version it creates on the day of the tag, not of the retry" {
  fake_versioned_repo
  jira_fake
  jira_two_tickets "" ""
  # A release whose Jira step was skipped (no token) days ago: only the annotated tag exists.
  printf 'v0.9.0\n\n%s\n%s\n' "$(key 3)" "$(key 12)" >"$BATS_TEST_TMPDIR/notes"
  GIT_COMMITTER_DATE="2026-01-05T10:00:00+0000" git -C "$D" tag -a v0.9.0 -F "$BATS_TEST_TMPDIR/notes" "$NOTES_BASE"
  run "$D/release.sh" jira-versions v0.9.0
  echo "$output"
  [ "$status" -eq 0 ]
  grep -qF -- '"name":"0.9.0","project":"COMP","released":true,"releaseDate":"2026-01-05"' "$STUB_LOG"
  [ "$(jira_fix_versions "$(key 3)")" = "0.9.0" ]
}

@test "jira-versions refuses a version without a tag, and a malformed one" {
  fake_versioned_repo
  jira_fake
  run "$D/release.sh" jira-versions v0.9.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"the tag v0.9.0 exists neither locally nor on origin"* ]]
  run "$D/release.sh" jira-versions banana
  [ "$status" -eq 2 ]
  [ "$(jira_writes)" -eq 0 ]
}

@test "deploy --version: a Jira failure on one ticket leaves the release successful and names it and the retry" {
  fake_versioned_repo
  jira_fake
  jira_two_tickets 1.0 1.0
  export FAKE_JIRA_FAIL="$(key 12)"
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Fix Version 0.9.0 NOT set on: $(key 12)"* ]]
  [[ "$output" == *"Retry (it touches only what is still missing): ./release.sh jira-versions v0.9.0"* ]]
  [[ "$output" == *"Jira Fix Version:        version 0.9.0 in COMP; FAILED for $(key 12); retry: ./release.sh jira-versions v0.9.0"* ]]
  # The three records exist, and the other ticket was updated.
  [[ "$output" == *"GitHub Release v0.9.0: created"* ]]
  [[ "$output" == *"bdi/asr:0.9.0 tagged"*"bdi/keycloak:0.9.0 tagged"* ]]
  [ "$(git -C "$D" cat-file -t v0.9.0)" = tag ]
  [ "$(jira_fix_versions "$(key 3)")" = "1.0,0.9.0" ]
  [ "$(jira_fix_versions "$(key 12)")" = "1.0" ]
  # The retry, with Jira healthy again, completes it and touches only what is missing.
  unset FAKE_JIRA_FAIL
  : >"$STUB_LOG"
  run "$D/release.sh" jira-versions v0.9.0
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(jira_writes)" -eq 1 ]
  [ "$(jira_fix_versions "$(key 12)")" = "1.0,0.9.0" ]
}

@test "deploy --version: a Jira failure creating the version leaves the release successful and names every ticket" {
  fake_versioned_repo
  jira_fake
  jira_two_tickets 1.0 1.0
  export FAKE_JIRA_FAIL=version
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Jira version 0.9.0 could not be created in COMP"* ]]
  [[ "$output" == *"Tickets not updated: $(key 3) $(key 12). Retry: ./release.sh jira-versions v0.9.0"* ]]
  [[ "$output" == *"GitHub Release v0.9.0: created"* ]]
  [[ "$output" == *"bdi/asr:0.9.0 tagged"*"bdi/keycloak:0.9.0 tagged"* ]]
  [ "$(jira_fix_versions "$(key 3)")" = "1.0" ]
  [[ "$output" == *"DEV deploy released and verified"* ]]
}

@test "deploy --version: a Jira failure reading the versions of COMP leaves the release successful and names every ticket" {
  fake_versioned_repo
  jira_fake
  jira_two_tickets 1.0 1.0
  export FAKE_JIRA_FAIL=versions
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"the versions of COMP could not be read"* ]]
  [[ "$output" == *"Tickets not updated: $(key 3) $(key 12). Retry: ./release.sh jira-versions v0.9.0"* ]]
  [[ "$output" == *"GitHub Release v0.9.0: created"* ]]
  [ "$(jira_writes)" -eq 0 ]
  [ "$(jira_fix_versions "$(key 3)")" = "1.0" ]
}

@test "deploy --version: a ticket the Jira GET cannot find is named, the others are updated, the release succeeds" {
  fake_versioned_repo
  jira_fake
  jira_issue "$(key 3)" 1.0   # key 12 has no issue in the fake: its GET fails
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Fix Version 0.9.0 NOT set on: $(key 12)"* ]]
  [[ "$output" == *"Retry (it touches only what is still missing): ./release.sh jira-versions v0.9.0"* ]]
  [[ "$output" == *"GitHub Release v0.9.0: created"* ]]
  [ "$(jira_fix_versions "$(key 3)")" = "1.0,0.9.0" ]
}

@test "deploy --version: without a Jira token the step is skipped, with the retry, and the release succeeds" {
  fake_versioned_repo
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Jira step skipped: JIRA_EMAIL and JIRA_API_TOKEN are not both set"* ]]
  [[ "$output" == *"Tickets not updated: $(key 3) $(key 12)."*"./release.sh jira-versions v0.9.0"* ]]
  [[ "$output" == *"Jira Fix Version:        skipped"* ]]
  [[ "$output" == *"GitHub Release v0.9.0: created"* ]]
  ! grep -q '^curl ' "$STUB_LOG" || false
}

# --- The ladder: dev, tst, preview, acc ----------------------------------------------------------------

@test "the ladder in ctn-deploy/ladder.yaml is dev, tst, preview, acc" {
  grep -qx 'environments: \[dev, tst, preview, acc\]' "$REPO_ROOT/ctn-deploy/ladder.yaml"
}

@test "ladder: deploy builds to dev only; to tst, acc and preview it exits 2 naming the allowed source" {
  fake_deploy_repo
  run "$D/release.sh" --env dev deploy --no-version --dry-run --keycloak-only
  echo "dev: $output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"DRY-RUN: would release: pin-release.sh --env dev"* ]]
  for pair in tst:dev preview:tst acc:preview; do
    e=${pair%%:*}; src=${pair#*:}
    : >"$STUB_LOG"
    for v in --no-version "--version 0.9.0"; do
      # shellcheck disable=SC2086 # $v is one flag or a flag and its value
      run "$D/release.sh" --env "$e" deploy $v --dry-run --keycloak-only
      echo "$e $v: $output"
      [ "$status" -eq 2 ]
      [[ "$output" == *"deploy builds only to dev, the first rung; $e takes only a promotion from $src: ./release.sh --env $e release --from $src"* ]]
      [ ! -s "$STUB_LOG" ]
    done
  done
}

# Runs release.sh release in a copy of the checkout with the real pin-release.sh (dry run, registry
# from release-stubs/az).
ladder_release() { # target [release flags...]
  local target=$1
  shift
  run "$CHECKOUT/release.sh" --env "$target" release "$@" --dry-run
  echo "$target $*: $output"
}

ladder_checkout() {
  cp "$REPO_ROOT/release.sh" "$REPO_ROOT/preview-lib.sh" "$REPO_ROOT/pin-release.sh" "$REPO_ROOT/pom.xml" "$CHECKOUT/"
  mkdir -p "$CHECKOUT/scripts/release"
  cp "$REPO_ROOT/scripts/release/release-baseline.sh" "$CHECKOUT/scripts/release/"
}

@test "ladder: release --from is allowed only from the rung directly below: tst from dev, preview from tst, acc from preview" {
  ladder_checkout
  for pair in tst:dev preview:tst acc:preview; do
    e=${pair%%:*}; src=${pair#*:}
    : >"$STUB_LOG"
    ladder_release "$e" --from "$src" --keycloak
    [ "$status" -eq 0 ]
    [[ "$output" == *"Release to $e"* ]]
    [[ "$output" == *"pinned on $src (origin/main)"* ]]
  done
  assert_nothing_pushed
}

@test "ladder: every other --from pair exits 2, naming the allowed source, before any az call" {
  ladder_checkout
  local refused=(
    dev:tst dev:preview dev:acc
    tst:preview tst:acc
    preview:dev preview:acc
    acc:dev acc:tst
  )
  for pair in "${refused[@]}"; do
    e=${pair%%:*}; from=${pair#*:}
    : >"$STUB_LOG"
    ladder_release "$e" --from "$from" --keycloak
    [ "$status" -eq 2 ]
    case "$e" in
      dev)     [[ "$output" == *"dev is the first rung: it takes a build, not a promotion from $from: ./release.sh --env dev deploy"* ]] ;;
      tst)     [[ "$output" == *"release to tst takes only --from dev, the rung below it (got --from $from): ./release.sh --env tst release --from dev"* ]] ;;
      acc)     [[ "$output" == *"release to acc takes only --from preview, the rung below it (got --from $from): ./release.sh --env acc release --from preview"* ]] ;;
      preview) [[ "$output" == *"release to preview takes only --from tst, the rung below it (got --from $from): ./release.sh --env preview release --from tst"* ]] ;;
    esac
    [ ! -s "$STUB_LOG" ]
  done
  assert_nothing_pushed
}

@test "ladder: release without --from goes to dev only; tst, acc and preview exit 2 naming their source" {
  ladder_checkout
  ladder_release dev --keycloak-only
  [ "$status" -eq 0 ]
  [[ "$output" == *"Release to dev"* ]]
  for pair in tst:dev preview:tst acc:preview; do
    e=${pair%%:*}; src=${pair#*:}
    : >"$STUB_LOG"
    ladder_release "$e" --keycloak-only
    [ "$status" -eq 2 ]
    [[ "$output" == *"release to $e takes only --from $src, the rung below it (got no --from)"* ]]
    [ ! -s "$STUB_LOG" ]
  done
  assert_nothing_pushed
}

@test "ladder: a missing ladder, one without an environments line, and an environment it does not list exit 2" {
  ladder_checkout
  printf 'environments: [dev, tst]\n' >"$CHECKOUT/ctn-deploy/ladder.yaml"
  ladder_release acc --from tst
  [ "$status" -eq 2 ]
  [[ "$output" == *"acc is not on the ladder (dev tst)"* ]]
  printf '# no list here\nrungs: dev\n' >"$CHECKOUT/ctn-deploy/ladder.yaml"
  ladder_release tst --from dev
  [ "$status" -eq 2 ]
  [[ "$output" == *"ctn-deploy/ladder.yaml holds no single 'environments: [<env>, ...]' line"* ]]
  rm "$CHECKOUT/ctn-deploy/ladder.yaml"
  ladder_release tst --from dev
  [ "$status" -eq 2 ]
  [[ "$output" == *"the ladder ctn-deploy/ladder.yaml is missing or unreadable"* ]]
  [[ "$output" == *"the emergency path outside it is ./pin-release.sh"* ]]
  fake_deploy_repo
  rm "$D/ctn-deploy/ladder.yaml"
  run "$D/release.sh" --env dev deploy --no-version --dry-run --keycloak-only
  [ "$status" -eq 2 ]
  [[ "$output" == *"the ladder ctn-deploy/ladder.yaml is missing or unreadable"* ]]
  ! grep -q '^mvn ' "$STUB_LOG" || false
  assert_nothing_pushed
}

@test "ladder: pin-release.sh run directly reads no ladder (the emergency path)" {
  rm "$CHECKOUT/ctn-deploy/ladder.yaml"
  run "$RELEASE" --env acc --from dev --keycloak --dry-run
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Release to acc"* ]]
  # Its code reads no ladder file (its header names the ladder only to say it is outside it).
  [ -z "$(grep -v '^[[:space:]]*#' "$RELEASE" | grep ladder || true)" ]
}

# The last line of a run's output.
last_line() { printf '%s\n' "$output" | tail -n 1; }

@test "ladder: a verified promotion ends with the command for the next rung; acc, the top rung, says the ladder ends" {
  ladder_checkout
  run "$CHECKOUT/release.sh" --env tst release --from dev --keycloak --yes
  echo "tst: $output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"tst released and verified"* ]]
  [[ "$(last_line)" == *"Next on the ladder: ./release.sh --env preview release --from tst --keycloak" ]]
  run "$CHECKOUT/release.sh" --env preview release --from tst --keycloak --yes
  echo "preview: $output"
  [ "$status" -eq 0 ]
  [[ "$(last_line)" == *"Next on the ladder: ./release.sh --env acc release --from preview --keycloak" ]]
  run "$CHECKOUT/release.sh" --env acc release --from preview --keycloak --yes
  echo "acc: $output"
  [ "$status" -eq 0 ]
  [[ "$(last_line)" == *"acc is the top of the ladder: there is no rung to promote it to" ]]
}

@test "ladder: the dev release of deploy --version names the promotion the ladder allows next" {
  fake_versioned_repo
  printf 'environments: [dev, preview, acc]\n' >"$D/ctn-deploy/ladder.yaml"
  git -C "$D" -c core.hooksPath=/dev/null commit -q -am "test fixture: a shorter ladder"
  git -C "$D" push -q origin main && git -C "$D" fetch -q origin
  versioned_deploy --version 0.9.0 --notes-since "$NOTES_BASE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"v0.9.0 released: dev runs it; promote it with ./release.sh --env preview release --from dev --keycloak"* ]]
}

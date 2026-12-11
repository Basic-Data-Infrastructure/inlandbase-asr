#!/usr/bin/env bats
# scripts/publish/next-version.sh against fixture git repositories: the next SemVer of a
# published artifact from its release tags and the Conventional Commits since the latest of them, and
# every refusal. TDR-CORE-0092 sets the rules: every published version is a plain x.y.z release; a pull
# request publishes none, and nothing ever carries a prerelease part, build metadata or SNAPSHOT.
#
# Run: nix-shell -p bats --run 'bats scripts/test/next-version.bats'

bats_require_minimum_version 1.5.0

load hermetic-stubs

setup() {
  hermetic_bash_at_least_4_1 "${BASH_VERSINFO[0]}" "${BASH_VERSINFO[1]}"
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRIPT="$REPO_ROOT/scripts/publish/next-version.sh"
  # A caller's git environment would point the fixture's git commands at the real repository.
  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_CEILING_DIRECTORIES
  export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
  export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
  export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
  W="$BATS_TEST_TMPDIR/work"
  git init -q -b main "$W"
  commit "chore: seed"
}

commit() { # message (subject, and optionally a blank line and a body)
  git -C "$W" -c core.hooksPath=/dev/null -c commit.gpgsign=false commit -q --allow-empty -m "$1"
}

tag() { # name
  git -C "$W" -c tag.gpgsign=false tag -a "$1" -m "$1"
}

next() { # args...
  run --separate-stderr "$SCRIPT" --repo "$W" "$@"
}

# A version the script printed: exactly the expected value on one line, and only numbers and dots:
# a plain x.y.z, never a prerelease part, build metadata or SNAPSHOT.
assert_published_version() { # expected
  [ "$status" -eq 0 ]
  [ "$output" = "$1" ]
  [ "${#lines[@]}" -eq 1 ]
  [[ "$output" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]
}

# A refusal: exit 2, nothing on stdout, a message on stderr.
assert_refused() { # stderr-fragment
  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [[ "$stderr" == *"$1"* ]]
}

@test "a fix after the latest release tag raises the patch version" {
  tag bdi-core/v1.2.3
  commit "fix(COMP-1): repair the thing" # ticket-tag-ok: a scoped subject as this repository writes them
  next --prefix bdi-core/v
  assert_published_version 1.2.4
}

@test "a feat after the latest release tag raises the minor version and resets the patch" {
  tag bdi-core/v1.2.3
  commit "feat(COMP-1): add the thing" # ticket-tag-ok: a scoped subject as this repository writes them
  next --prefix bdi-core/v
  assert_published_version 1.3.0
}

@test "a subject that is not a Conventional Commit counts as a patch" {
  tag bdi-core/v1.2.3
  commit "Merge pull request #12 from somewhere"
  next --prefix bdi-core/v
  assert_published_version 1.2.4
}

@test "a ! after the type raises the major version" {
  tag bdi-core/v1.2.3
  commit "feat!: drop the old endpoint"
  next --prefix bdi-core/v
  assert_published_version 2.0.0
}

@test "a ! after a scoped type raises the major version" {
  tag bdi-core/v1.2.3
  commit "fix(COMP-1)!: change what the response means" # ticket-tag-ok: a scoped subject as this repository writes them
  next --prefix bdi-core/v
  assert_published_version 2.0.0
}

@test "a BREAKING CHANGE footer raises the major version" {
  tag bdi-core/v1.2.3
  commit "$(printf 'fix(COMP-1): rename the field\n\nBREAKING CHANGE: the field is called id now')" # ticket-tag-ok: a scoped subject as this repository writes them
  next --prefix bdi-core/v
  assert_published_version 2.0.0
}

@test "a BREAKING-CHANGE footer raises the major version" {
  tag bdi-core/v1.2.3
  commit "$(printf 'chore: rename the field\n\nBREAKING-CHANGE: the field is called id now')"
  next --prefix bdi-core/v
  assert_published_version 2.0.0
}

@test "BREAKING CHANGE in the middle of a body line is not a footer" {
  tag bdi-core/v1.2.3
  commit "$(printf 'docs: explain the policy\n\nWe avoid a BREAKING CHANGE: see TDR-CORE-0092.')"
  next --prefix bdi-core/v
  assert_published_version 1.2.4
}

@test "the largest bump among the commits since the tag wins" {
  tag bdi-core/v1.2.3
  commit "fix: one"
  commit "feat: two"
  commit "chore: three"
  next --prefix bdi-core/v
  assert_published_version 1.3.0
}

@test "commits before the latest tag do not count" {
  commit "feat!: an old break"
  tag bdi-core/v2.0.0
  commit "fix: a new fix"
  next --prefix bdi-core/v
  assert_published_version 2.0.1
}

@test "the latest tag is the highest version, not the last in text order" {
  tag bdi-core/v1.9.0
  commit "fix: between"
  tag bdi-core/v1.10.0
  commit "fix: after"
  next --prefix bdi-core/v
  assert_published_version 1.10.1
}

@test "tags with another prefix are ignored" {
  tag bdi-core/v1.2.3
  commit "fix: one"
  tag v9.9.9
  tag tst/asr/5.0.0
  tag bdi-marketplace/v3.0.0
  next --prefix bdi-core/v
  assert_published_version 1.2.4
}

@test "a tag with a prerelease part, made by hand, is not a release to count from" {
  tag bdi-core/v1.2.3
  commit "feat: one"
  tag bdi-core/v1.3.0-rc.1
  commit "fix: two"
  next --prefix bdi-core/v
  assert_published_version 1.3.0
}

@test "a release tag not reachable from HEAD is ignored" {
  tag bdi-core/v1.2.3
  git -C "$W" switch -q -c elsewhere
  commit "feat: elsewhere"
  tag bdi-core/v1.3.0
  git -C "$W" switch -q main
  commit "fix: here"
  next --prefix bdi-core/v
  assert_published_version 1.2.4
}

@test "with no matching tag the version is the default initial version" {
  tag v9.9.9
  commit "feat: something"
  next --prefix bdi-core/v
  assert_published_version 0.1.0
}

@test "with no matching tag the version is the given initial version" {
  commit "feat: something"
  next --prefix bdi-core/v --initial 1.0.0
  assert_published_version 1.0.0
}

@test "no commits since the latest tag is refused: there is nothing to release" {
  tag bdi-core/v1.2.3
  next --prefix bdi-core/v
  assert_refused "no commits since bdi-core/v1.2.3"
}

@test "a missing prefix is refused" {
  next
  assert_refused "--prefix"
}

@test "an empty prefix is refused" {
  next --prefix ""
  assert_refused "--prefix"
}

@test "the former prerelease options are refused: a pull request publishes no version" {
  next --prefix bdi-core/v --pr 42 --sha HEAD
  assert_refused "--pr"
  next --prefix bdi-core/v --sha HEAD
  assert_refused "--sha"
}

@test "an initial version that is not plain SemVer is refused" {
  next --prefix bdi-core/v --initial 1.0.0-SNAPSHOT
  assert_refused "--initial"
  next --prefix bdi-core/v --initial 1.0
  assert_refused "--initial"
}

@test "a directory that is not a git repository is refused" {
  mkdir "$BATS_TEST_TMPDIR/plain"
  run --separate-stderr "$SCRIPT" --repo "$BATS_TEST_TMPDIR/plain" --prefix bdi-core/v
  assert_refused "not a git repository"
}

@test "a repository with no commits is refused, not read as one with no tags" {
  git init -q -b main "$BATS_TEST_TMPDIR/empty"
  run --separate-stderr "$SCRIPT" --repo "$BATS_TEST_TMPDIR/empty" --prefix bdi-core/v
  assert_refused "no commit at HEAD"
}

@test "a shallow clone is refused: its release tags are missing, so the version would regress" {
  tag bdi-core/v1.2.3
  commit "fix: one"
  git clone -q --depth 1 "file://$W" "$BATS_TEST_TMPDIR/shallow"
  run --separate-stderr "$SCRIPT" --repo "$BATS_TEST_TMPDIR/shallow" --prefix bdi-core/v
  assert_refused "shallow clone"
  [[ "$stderr" == *"fetch-depth: 0"* ]]
}

@test "an unknown argument is refused" {
  next --prefix bdi-core/v --bogus
  assert_refused "--bogus"
}

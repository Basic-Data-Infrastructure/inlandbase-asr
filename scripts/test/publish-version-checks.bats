#!/usr/bin/env bats
# The version checks of the four reusable publish workflows: every published version is a plain
# x.y.z release, only numbers and dots (TDR-CORE-0092), and a run is a release or a dry run, never a
# pull-request prerelease. Each test reads the workflow's own plain= pattern from the workflow file,
# so a check that drifts fails here and not on the first real publish.
#
# Run: nix-shell -p bats --run 'bats scripts/test/publish-version-checks.bats'

bats_require_minimum_version 1.5.0

load hermetic-stubs

WORKFLOWS=(reusable-maven-publish.yml reusable-npm-publish.yml reusable-oci-publish.yml reusable-chart-publish.yml)

setup() {
  # A [[ ]] that fails mid-test fails the test only on bash 4.1 and later.
  hermetic_bash_at_least_4_1 "${BASH_VERSINFO[0]}" "${BASH_VERSINFO[1]}"
  WF="$BATS_TEST_DIRNAME/../../.github/workflows"
}

# The workflow's plain= pattern, exactly as the workflow file writes it.
plain_pattern() { # workflow-file
  local line
  line="$(grep -E "^[[:space:]]*plain='[^']*'$" "$WF/$1")"
  [ "$(wc -l <<<"$line")" -eq 1 ] || return 1
  line="${line#*\'}"
  printf '%s' "${line%\'}"
}

accepts() { # workflow-file version
  local pattern
  pattern="$(plain_pattern "$1")"
  [ -n "$pattern" ]
  [[ "$2" =~ $pattern ]]
}

refuses() { # workflow-file version
  local pattern
  pattern="$(plain_pattern "$1")"
  [ -n "$pattern" ]
  if [[ "$2" =~ $pattern ]]; then
    echo "$1 accepts $2" >&2
    return 1
  fi
}

@test "every publish workflow accepts a plain x.y.z release" {
  local wf
  for wf in "${WORKFLOWS[@]}"; do
    accepts "$wf" 1.3.0
    accepts "$wf" 0.1.0
    accepts "$wf" 10.20.30
  done
}

@test "every publish workflow refuses anything but numbers and dots in x.y.z form" {
  local wf version
  for wf in "${WORKFLOWS[@]}"; do
    for version in 1.3.0-pr.42.0123456789ab 1.3.0-alpha.42.g0123456789ab 1.3.0-rc.1 1.3.0-SNAPSHOT \
      1.3.0+5 1.3.0.4 1.3 v1.3.0 01.3.0 ''; do
      refuses "$wf" "$version"
    done
  done
}

@test "every publish workflow checks the version against its plain pattern, in every mode" {
  grep -qF '[[ "$VERSION" =~ $plain ]] || {' "$WF/reusable-npm-publish.yml"
  grep -qF '[[ "$VERSION" =~ $plain ]] || {' "$WF/reusable-oci-publish.yml"
  grep -qF '[[ "$VERSION" =~ $plain ]] || {' "$WF/reusable-chart-publish.yml"
  grep -qF '[[ "$version" =~ $plain ]] || {' "$WF/reusable-maven-publish.yml"
}

@test "every publish workflow knows only release and dry-run, and no prerelease" {
  local wf
  for wf in "${WORKFLOWS[@]}"; do
    grep -qF 'release | dry-run) ;;' "$WF/$wf"
    if grep -qi 'prerelease' "$WF/$wf"; then
      echo "$wf still mentions a prerelease" >&2
      return 1
    fi
  done
}

@test "every publish workflow accepts the version next-version.sh actually prints" {
  # The fixtures above are literals; this ties the checks to the producer of the version.
  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_CEILING_DIRECTORIES
  export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
  export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
  export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
  local repo="$BATS_TEST_TMPDIR/repo" version wf
  git init -q -b main "$repo"
  git -C "$repo" -c core.hooksPath=/dev/null -c commit.gpgsign=false commit -q --allow-empty -m "feat: one"
  version="$("$BATS_TEST_DIRNAME/../publish/next-version.sh" --repo "$repo" --prefix bdi-core/v)"
  [ "$version" = 0.1.0 ]
  for wf in "${WORKFLOWS[@]}"; do
    accepts "$wf" "$version"
  done
}

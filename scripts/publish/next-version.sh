#!/usr/bin/env bash
# The next version of a published artifact (TDR-CORE-0092): a plain x.y.z release worked out from the
# latest release tag and the Conventional Commits since it. A merge to main publishes that version.
# A pull request publishes none: a change that spans Core and an application releases Core first,
# and the application then moves to that release (TDR-INLANDBASE-0100 §3).
#
# Usage:
#   next-version.sh --prefix <tag-prefix> [--initial <x.y.z>] [--repo <dir>]
#
#   --prefix   the tag prefix that marks this artifact's releases, e.g. bdi-core/v. Only tags
#              <prefix>X.Y.Z reachable from HEAD count; any other tag is ignored, so the ASR release
#              tags (vX.Y.Z, tst/<unit>/<semver>) in the same repository cannot change the result.
#   --initial  the version when no such tag exists yet (default 0.1.0). Printed as is, not bumped.
#   --repo     the git checkout to read (default: the current directory). It must be a full clone
#              with its tags (actions/checkout: fetch-depth: 0): a shallow clone lacks the release
#              tags, and counting from none would regress the version, so it is refused.
#
# The bump, over every commit since the latest release tag: a ! after the type, or a
# "BREAKING CHANGE:" / "BREAKING-CHANGE:" footer, raises the major version; a feat raises the minor
# version; anything else, including a subject that is no Conventional Commit, the patch version.
#
# Prints exactly one version on stdout and exits 0: only numbers and dots, never a prerelease part,
# build metadata (+...) or SNAPSHOT (TDR-CORE-0092).
# On bad input, or when there is no commit since the latest release tag (nothing to release), it
# prints nothing on stdout, a message on stderr, and exits 2.
set -euo pipefail

readonly SEMVER_RE='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'

die() {
  echo "next-version: $*" >&2
  exit 2
}

prefix="" prefix_given=false initial="0.1.0" repo="."
while (($#)); do
  case "$1" in
    --prefix | --initial | --repo)
      (($# >= 2)) || die "$1 needs a value"
      case "$1" in
        --prefix) prefix="$2" prefix_given=true ;;
        --initial) initial="$2" ;;
        --repo) repo="$2" ;;
      esac
      shift 2
      ;;
    *) die "unknown argument: $1" ;;
  esac
done

[[ "$prefix_given" == true && -n "$prefix" ]] || die "--prefix <tag-prefix> is required and must not be empty"
[[ "$initial" =~ $SEMVER_RE ]] || die "--initial must be plain SemVer x.y.z, got: $initial"

git -C "$repo" rev-parse --git-dir >/dev/null 2>&1 || die "not a git repository: $repo"
git -C "$repo" rev-parse --verify --quiet 'HEAD^{commit}' >/dev/null || die "no commit at HEAD in $repo"
shallow="$(git -C "$repo" rev-parse --is-shallow-repository)" || die "cannot tell whether $repo is a shallow clone"
[[ "$shallow" == false ]] \
  || die "$repo is a shallow clone: its release tags are missing, so the version would regress; fetch the full history and tags (actions/checkout: fetch-depth: 0)"

# The highest <prefix>X.Y.Z tag reachable from HEAD; a tag with anything after X.Y.Z is not a release.
latest="" latest_version=""
while IFS= read -r candidate; do
  [[ "$candidate" == "$prefix"* ]] || continue
  version="${candidate#"$prefix"}"
  [[ "$version" =~ $SEMVER_RE ]] || continue
  if [[ -z "$latest_version" ]] \
    || [[ "$(printf '%s\n%s\n' "$latest_version" "$version" | sort -V | tail -n 1)" == "$version" ]]; then
    latest="$candidate" latest_version="$version"
  fi
done < <(git -C "$repo" tag --merged HEAD --list)

if [[ -z "$latest" ]]; then
  next="$initial"
else
  [[ "$latest_version" =~ $SEMVER_RE ]]
  major="${BASH_REMATCH[1]}" minor="${BASH_REMATCH[2]}" patch="${BASH_REMATCH[3]}"
  # NUL-separated full messages, so a footer in the body is seen and messages cannot run together.
  bump="" count=0
  while IFS= read -r -d '' message; do
    count=$((count + 1))
    subject="${message%%$'\n'*}"
    if [[ "$subject" =~ ^[A-Za-z]+(\([^\)]*\))?!: ]] \
      || grep -Eq '^BREAKING[ -]CHANGE: ' <<<"$message"; then
      bump=major
    elif [[ "$subject" =~ ^feat(\([^\)]*\))?: && "$bump" != major ]]; then
      bump=minor
    elif [[ -z "$bump" ]]; then
      bump=patch
    fi
  done < <(git -C "$repo" log -z --format=%B "$latest..HEAD")
  ((count > 0)) || die "no commits since $latest: nothing to release"
  case "$bump" in
    major) next="$((major + 1)).0.0" ;;
    minor) next="$major.$((minor + 1)).0" ;;
    patch) next="$major.$minor.$((patch + 1))" ;;
  esac
fi

printf '%s\n' "$next"

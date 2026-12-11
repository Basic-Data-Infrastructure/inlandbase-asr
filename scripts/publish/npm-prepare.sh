#!/usr/bin/env bash
# Prepares the @basic-data-infrastructure portal packages for publishing, in place: run it in the publishing
# workflow's own checkout, never on a working copy you mean to commit.
#
#   - sets each package's version to the version being published;
#   - pins every @basic-data-infrastructure dependency, in every dependency section, to that same version, so the
#     portals depend on the core-ui published in the same run and never on 1.0.0-SNAPSHOT or a
#     file: path that only exists in this repository;
#   - names the publishing repository in `repository`, which is how GitHub Packages links a package
#     to the repository it came from.
#
# Usage: scripts/publish/npm-prepare.sh --version <x.y.z[-pre]> --repository <owner/name> <package-dir>...
# Exits 0 when every package was written; 2 with a message on stderr, and no package changed, on
# bad input. Needs jq.
set -euo pipefail

die() {
  echo "npm-prepare: $*" >&2
  exit 2
}

version="" repository=""
dirs=()
while (($#)); do
  case "$1" in
    --version | --repository)
      (($# >= 2)) || die "$1 needs a value"
      if [[ "$1" == --version ]]; then version="$2"; else repository="$2"; fi
      shift 2
      ;;
    -*) die "unknown option: $1" ;;
    *) dirs+=("$1"); shift ;;
  esac
done

((${#dirs[@]})) || die "usage: npm-prepare.sh --version <version> --repository <owner/name> <package-dir>..."
# A plain x.y.z release, only numbers and dots: no prerelease part, build metadata or SNAPSHOT is
# ever published (TDR-CORE-0092).
[[ "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] \
  || die "--version must be a plain x.y.z release, got: '$version'"
[[ "$repository" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || die "--repository must be <owner>/<name>, got: '$repository'"
command -v jq >/dev/null || die "needs jq on PATH"

# Every package is checked before any is written, so a bad argument leaves all of them untouched.
for dir in "${dirs[@]}"; do
  [[ -f "$dir/package.json" ]] || die "no package.json in $dir"
  name="$(jq -r '.name // ""' "$dir/package.json")" || die "$dir/package.json is not valid JSON"
  [[ "$name" == @basic-data-infrastructure/* ]] || die "$dir holds '$name', which is outside the @basic-data-infrastructure scope"
done

for dir in "${dirs[@]}"; do
  tmp="$(mktemp "$dir/package.json.XXXXXX")"
  jq --arg v "$version" --arg url "git+https://github.com/$repository.git" '
    .version = $v
    | .repository = {type: "git", url: $url}
    | reduce ("dependencies", "peerDependencies", "devDependencies", "optionalDependencies") as $s (.;
        if has($s) then .[$s] |= with_entries(if (.key | startswith("@basic-data-infrastructure/")) then .value = $v else . end)
        else . end)
  ' "$dir/package.json" >"$tmp"
  mv "$tmp" "$dir/package.json"
  echo "$(jq -r .name "$dir/package.json") $version"
done

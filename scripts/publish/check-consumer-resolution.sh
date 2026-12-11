#!/usr/bin/env bash
# Checks, after a consumer build, that every BDI library it used came from the dry-run publish
# output and from nowhere else: not from a reactor build, not from an earlier `mvn install`, not
# from a file: path or a symlink into the source tree. scripts/publish/consumer-build.sh runs it
# after each build.
#
#   check-consumer-resolution.sh maven <local-repository> <version>
#     Every org.bdinetwork .pom and .jar in the (otherwise empty) local repository was downloaded
#     from the repository with id dry-run: Maven's _remote.repositories records it as
#     <file>>dry-run=. An installed or reactor artifact records an empty repository id; one from
#     any other repository records that repository's id. Each is at <version>.
#
#   check-consumer-resolution.sh npm <portal-webui-dir> <version> <registry-url>
#     Every @basic-data-infrastructure package in package.json is pinned to <version>; every @basic-data-infrastructure entry of
#     package-lock.json is resolved from <registry-url> and is no link; node_modules/@basic-data-infrastructure
#     holds real directories at <version>, no symlinks.
#
# Exits 0 when everything came from the dry run, 1 with one line per finding otherwise, 2 on bad
# usage.
set -euo pipefail

die() {
  echo "check-consumer-resolution: $*" >&2
  exit 2
}

findings=()
finding() { findings+=("$1"); }

# Where _remote.repositories says <name> came from: its repository id, or why there is none.
# A literal prefix match, so no character of the file name is read as a pattern.
origin() { # remote-repositories-file name
  local line id
  [[ -f "$1" ]] || { echo "no _remote.repositories record"; return; }
  while IFS= read -r line; do
    [[ "$line" == "$2>"* ]] || continue
    id="${line#"$2>"}" id="${id%=}"
    echo "${id:-installed or reactor}"
    return
  done <"$1"
  echo "no _remote.repositories record of $2"
}

check_maven() { # local-repo version
  local repo="$1" version="$2" root="$1/org/bdinetwork" file dir name
  [[ -d "$repo" ]] || die "no local repository at $repo"
  local count=0
  if [[ -d "$root" ]]; then
    while IFS= read -r -d '' file; do
      count=$((count + 1))
      dir="${file%/*}" name="${file##*/}"
      [[ "${dir##*/}" == "$version" ]] || finding "maven: ${file#"$repo"/} is not at version $version"
      if ! grep -qxF "$name>dry-run=" "$dir/_remote.repositories" 2>/dev/null; then
        finding "maven: ${file#"$repo"/} was not downloaded from the dry-run repository ($(origin "$dir/_remote.repositories" "$name"))"
      fi
    done < <(find "$root" -type f \( -name '*.pom' -o -name '*.jar' \) -print0)
  fi
  ((count)) || finding "maven: no org.bdinetwork artifact in $repo: the build used none from the dry run"
}

check_npm() { # webui-dir version registry
  local web="$1" version="$2" registry="${3%/}/" pkg bad installed
  [[ -f "$web/package.json" && -f "$web/package-lock.json" ]] || die "no package.json and package-lock.json in $web"
  # Every dependency section, read the same way by the pin check and the any-dependency check.
  local deps='def bdi: [.dependencies, .devDependencies, .peerDependencies, .optionalDependencies]
    | map(. // {} | to_entries[]) | map(select(.key | startswith("@basic-data-infrastructure/")));'
  bad="$(jq -r --arg v "$version" "$deps"'
    bdi[] | select(.value != $v)
    | "npm: package.json pins \(.key) to \(.value), not \($v)"' "$web/package.json")"
  [[ -z "$bad" ]] || while IFS= read -r line; do finding "$line"; done <<<"$bad"
  [[ "$(jq "$deps"' bdi | length' "$web/package.json")" -gt 0 ]] \
    || finding "npm: package.json has no @basic-data-infrastructure dependency"
  bad="$(jq -r --arg r "$registry" '
    .packages // {} | to_entries[]
    | select((.key | test("(^|/)node_modules/@basic-data-infrastructure/")) or (.value.name // "" | startswith("@basic-data-infrastructure/")))
    | select((.value.resolved // "") | startswith($r) | not)
    | "npm: package-lock.json entry \(.key) resolves to \(.value.resolved // "nothing")\(if .value.link then " (a link)" else "" end), not \($r)"' "$web/package-lock.json")"
  [[ -z "$bad" ]] || while IFS= read -r line; do finding "$line"; done <<<"$bad"
  for pkg in "$web"/node_modules/@basic-data-infrastructure/*; do
    [[ -e "$pkg" ]] || { finding "npm: nothing installed in $web/node_modules/@basic-data-infrastructure"; break; }
    if [[ -L "$pkg" ]]; then
      finding "npm: node_modules/@basic-data-infrastructure/${pkg##*/} is a symlink to $(readlink "$pkg")"
    elif [[ ! -f "$pkg/package.json" ]]; then
      finding "npm: node_modules/@basic-data-infrastructure/${pkg##*/} has no package.json"
    else
      installed="$(jq -r .version "$pkg/package.json")"
      [[ "$installed" == "$version" ]] || finding "npm: node_modules/@basic-data-infrastructure/${pkg##*/} is at $installed, not $version"
    fi
  done
}

case "${1:-}" in
  maven) (($# == 3)) || die "usage: check-consumer-resolution.sh maven <local-repository> <version>"; check_maven "$2" "$3" ;;
  npm) (($# == 4)) || die "usage: check-consumer-resolution.sh npm <portal-webui-dir> <version> <registry-url>"; check_npm "$2" "$3" "$4" ;;
  *) die "usage: check-consumer-resolution.sh maven|npm ..." ;;
esac

if ((${#findings[@]})); then
  printf '%s\n' "${findings[@]}"
  exit 1
fi
echo "check-consumer-resolution: $1: every BDI library came from the dry run"

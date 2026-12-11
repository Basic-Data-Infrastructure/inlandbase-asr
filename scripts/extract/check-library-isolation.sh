#!/usr/bin/env bash
# Checks that a library tree holds no CTN material before it is pushed to a public repository
# (bdi-core, bdi-marketplace). A published commit cannot be taken back, so this runs before the first
# push and on every change after it.
#
#   check-library-isolation.sh [--no-gitleaks] <tree>
#
# Reports, one line per finding, sorted:
#   <path>:<line>: <rule>             a text rule in denylist.txt matched that line
#   <path>: <rule>                    a path rule in denylist.txt matched that file's or symlink's path
#   <path>:<line>: gitleaks <rule-id> gitleaks found a secret there; the secret itself is never printed
# Paths are relative to <tree>. Give it the files as they will be published, for example unpacked from
# git archive: everything but .git is checked, build output and node_modules included. The text and path
# rules skip this check's own two files when they sit inside <tree>, since denylist.txt names every word
# it looks for. gitleaks runs with gitleaks.toml from this folder and no ignore file, so nothing inside
# <tree> can switch a rule off.
#
# Needs bash, find, grep, sort, mktemp, rm, cat, dirname and basename; and gitleaks and jq unless
# --no-gitleaks. Nothing else, so the folder can be copied into another repository as it is.
#
# Exits 0 on a clean tree, 1 when there is a finding, 2 on bad usage, a missing tool, a bad denylist or
# any failure while scanning: a scan that did not complete never passes.
set -Eeuo pipefail
export LC_ALL=C

die() {
  echo "check-library-isolation: $*" >&2
  exit 2
}
trap 'die "unexpected failure at line $LINENO"' ERR

usage() {
  echo "usage: check-library-isolation.sh [--no-gitleaks] <tree>" >&2
  exit 2
}

here="$(cd -P "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
self="$here/$(basename "${BASH_SOURCE[0]}")"
denylist="$here/denylist.txt"
gitleaks_config="$here/gitleaks.toml"

run_gitleaks=1
trees=()
while (($#)); do
  case "$1" in
    --no-gitleaks) run_gitleaks=0 ;;
    -h | --help | -*) usage ;;
    *) trees+=("$1") ;;
  esac
  shift
done
((${#trees[@]} == 1)) || usage
[[ -d "${trees[0]}" ]] || die "no directory ${trees[0]}"
tree="$(cd -P "${trees[0]}" && pwd)"
[[ -f "$denylist" ]] || die "no denylist at $denylist"
if ((run_gitleaks)); then
  command -v gitleaks >/dev/null || die "gitleaks is not on PATH; install it, or pass --no-gitleaks to skip the secret scan"
  command -v jq >/dev/null || die "jq is not on PATH; gitleaks' report is read with it"
  [[ -f "$gitleaks_config" ]] || die "no gitleaks config at $gitleaks_config"
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
findings="$work/findings"
: >"$findings"

# The check's own files, relative to the tree, when it sits inside it.
own=()
if [[ "$here" == "$tree"/* ]]; then
  own=("${self#"$tree"/}" "${denylist#"$tree"/}")
fi
is_own() { # path
  local o
  ((${#own[@]})) || return 1 # bash before 4.4 treats "${own[@]}" of an empty array as unset
  for o in "${own[@]}"; do [[ "$1" == "$o" ]] && return 0; done
  return 1
}

# Every file and symlink the path rules see, relative to the tree, NUL-separated. A symlink's target
# is read by the text rules where it lies inside the tree, as a file of its own.
files="$work/files"
(cd "$tree" && find . -name .git -prune -o \( -type f -o -type l \) -print0) >"$work/found" ||
  die "could not list the files in $tree"
while IFS= read -r -d '' f; do
  f="${f#./}"
  is_own "$f" || printf '%s\0' "$f"
done <"$work/found" >"$files"

# Runs grep, and dies unless it found something (0) or nothing (1): an error never reads as "clean".
grep_or_die() { # rule grep-args...
  local rule="$1" status=0
  shift
  grep "$@" >"$work/hits" || status=$?
  ((status <= 1)) || die "grep failed for rule $rule (exit $status)"
}

scan_text() { # rule pattern [-i]
  local rule="$1" pattern="$2" path line
  shift 2
  # -Z ends each file name with NUL, so a name with a colon in it keeps its line number.
  (cd "$tree" && grep_or_die "$rule" -r -n -I -H -Z -E "$@" --exclude-dir=.git -e "$pattern" .)
  while IFS= read -r -d '' path && IFS=: read -r line _; do
    path="${path#./}"
    is_own "$path" || printf '%s:%s: %s\n' "$path" "$line" "$rule"
  done <"$work/hits" >>"$findings"
}

scan_path() { # rule pattern
  local rule="$1" pattern="$2" path
  grep_or_die "$rule" -z -i -E -e "$pattern" "$files"
  while IFS= read -r -d '' path; do
    printf '%s: %s\n' "$path" "$rule"
  done <"$work/hits" >>"$findings"
}

while read -r rule scope pattern || [[ -n "$rule" ]]; do
  [[ -z "$rule" || "$rule" == \#* ]] && continue
  [[ -n "$pattern" ]] || die "denylist line for $rule has no pattern"
  case "$scope" in
    text) scan_text "$rule" "$pattern" -i ;;
    text-case) scan_text "$rule" "$pattern" ;;
    path) scan_path "$rule" "$pattern" ;;
    *) die "denylist line for $rule has unknown scope '$scope'" ;;
  esac
done <"$denylist"

if ((run_gitleaks)); then
  report="$work/gitleaks.json"
  mkdir "$work/no-ignore"
  # gitleaks reads a .gitleaksignore from its working directory by default; run it from an empty one.
  (cd "$work/no-ignore" && gitleaks dir --no-banner --redact --exit-code 0 --config "$gitleaks_config" \
    --gitleaks-ignore-path "$work/no-ignore" --report-format json --report-path "$report" "$tree") \
    >/dev/null 2>"$work/gitleaks.err" || die "gitleaks failed: $(cat "$work/gitleaks.err")"
  jq -r --arg tree "$tree/" '.[] | "\(.File | ltrimstr($tree) | ltrimstr("./")):\(.StartLine): gitleaks \(.RuleID)"' "$report" >>"$findings" ||
    die "could not read gitleaks' report"
fi

if [[ -s "$findings" ]]; then
  sort -u "$findings"
  exit 1
fi

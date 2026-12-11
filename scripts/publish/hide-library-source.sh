#!/usr/bin/env bash
# Hides library source directories of this repository from a build, and puts them back.
# scripts/publish/consumer-build.sh hides both library directories (bdi-core and bdi-marketplace, which
# hold every Core and Marketplace module) before it builds the CTN application from the dry-run
# packages, so a test that still reads their source by relative path fails there, as it will in the CTN repository after the split (TDR-INLANDBASE-0100). It
# moves the directories aside rather than deleting them, so a run in a working copy loses nothing.
#
#   hide-library-source.sh hide <checkout> <stash> <dir>...
#     Moves each <checkout>/<dir> to <stash>/<dir>. Checks every directory first and moves none when
#     one is missing from the checkout or already in the stash.
#   hide-library-source.sh restore <checkout> <stash>
#     Moves everything in <stash> back to <checkout>. Leaves an entry in the stash, and fails, when
#     the checkout has that name again; it never overwrites.
#
# Exits 0 on success, 1 when it refused, 2 on bad usage.
set -euo pipefail

die() {
  echo "hide-library-source: $*" >&2
  exit 2
}

hide() { # checkout stash dir...
  local checkout="$1" stash="$2" dir refused=0
  shift 2
  (($#)) || die "name at least one directory to hide"
  for dir in "$@"; do
    [[ -n "$dir" && "$dir" != */* && "$dir" != . && "$dir" != .. ]] || die "not a top-level directory name: '$dir'"
    if [[ ! -d "$checkout/$dir" || -L "$checkout/$dir" ]]; then
      echo "hide-library-source: $checkout has no directory $dir" >&2
      refused=1
    fi
    if [[ -e "$stash/$dir" || -L "$stash/$dir" ]]; then
      echo "hide-library-source: $stash already holds $dir; restore it first" >&2
      refused=1
    fi
  done
  ((refused == 0)) || exit 1
  mkdir -p "$stash"
  for dir in "$@"; do
    mv "$checkout/$dir" "$stash/$dir"
    echo "hide-library-source: hid $dir"
  done
}

restore() { # checkout stash
  local checkout="$1" stash="$2" entry name refused=0
  [[ -d "$stash" ]] || return 0
  for entry in "$stash"/* "$stash"/.[!.]*; do
    [[ -e "$entry" || -L "$entry" ]] || continue
    name="${entry##*/}"
    if [[ -e "$checkout/$name" || -L "$checkout/$name" ]]; then
      echo "hide-library-source: $checkout has $name again; left the hidden copy in $stash" >&2
      refused=1
      continue
    fi
    mv "$entry" "$checkout/$name"
    echo "hide-library-source: restored $name"
  done
  ((refused == 0)) || exit 1
}

case "${1:-}" in
  hide) (($# >= 4)) || die "usage: hide-library-source.sh hide <checkout> <stash> <dir>..."; shift; hide "$@" ;;
  restore) (($# == 3)) || die "usage: hide-library-source.sh restore <checkout> <stash>"; restore "$2" "$3" ;;
  *) die "usage: hide-library-source.sh hide|restore ..." ;;
esac

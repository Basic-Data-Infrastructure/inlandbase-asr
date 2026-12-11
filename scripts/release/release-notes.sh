#!/usr/bin/env bash
# The release notes of one version: the ticket keys of the commits it adds, from git alone, so it
# runs on a laptop and in GitHub Actions (no Jira, no acli).
#
# Usage: scripts/release/release-notes.sh <from> <to> [<version>]
#   from     commit-ish the previous version was built from (its v* tag), or for the first version
#            the revision that ran before it
#   to       the built commit
#   version  MAJOR.MINOR.PATCH, without the v; given, the notes open with a heading line
#
# Prints, on stdout:
#   v<version> (<short sha of to>)   only when a version is given
#   COMP-<n>            one per line, unique, in numeric order; none for an empty range
#
# Which commits count: those in <from>..<to> that are no merge, read by their subject only, the
# same rule as .claude/skills/preview-test-notes/scripts/tickets-since.sh, plus two exclusions:
#   - the second parent of a first-parent merge whose tree equals its first parent's (a merge that
#     only re-records history, e.g. of a branch that was squash-merged before) and what it reaches;
#   - a commit whose every changed file is under ctn-deploy/: a release commit, which names the
#     standing release ticket.
#
# Without a version only the keys are printed: pin-release.sh lists the tickets an environment
# receives with that form, so one implementation decides which commits count.
#
# Exit status: 0 with the notes printed; 2 for a usage error.
set -euo pipefail

usage() { sed -n '/^# Usage:/,/^#$/p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }

[[ $# -eq 2 || $# -eq 3 ]] || usage
from=$1 to=$2 version=${3:-}
if [[ $# -eq 3 ]]; then
  [[ "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] \
    || { echo "ERROR: version must be MAJOR.MINOR.PATCH (got $version)" >&2; exit 2; }
fi
from_sha="$(git rev-parse -q --verify "$from^{commit}")" || { echo "ERROR: $from names no commit" >&2; exit 2; }
to_sha="$(git rev-parse -q --verify "$to^{commit}")" || { echo "ERROR: $to names no commit" >&2; exit 2; }

excludes=()
while read -r m; do
  [[ -n "$m" ]] || continue
  if git diff --quiet "$m^1" "$m"; then excludes+=("$m^2"); fi
done < <(git rev-list --merges --first-parent "$from_sha..$to_sha")
not_args=()
[[ ${#excludes[@]} -eq 0 ]] || not_args=(--not "${excludes[@]}")

only_deploy() { # commit -> 0 when it changes at least one file and every one is under ctn-deploy/
  local files
  files="$(git diff-tree --no-commit-id --name-only -r "$1")"
  [[ -n "$files" ]] && ! grep -qv '^ctn-deploy/' <<<"$files"
}

# The version heading is printed only when a version argument was given.
[[ $# -lt 3 ]] || echo "v$version ($(git rev-parse --short "$to_sha"))"
while read -r c subject; do
  [[ -n "$c" ]] || continue
  if only_deploy "$c"; then continue; fi
  grep -oE 'COMP-[0-9]+' <<<"$subject" || true
done < <(git log --no-merges --format='%H %s' "$from_sha..$to_sha" ${not_args[@]+"${not_args[@]}"}) \
  | sort -u -t- -k2,2n

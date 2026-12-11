#!/usr/bin/env bash
# List what changed between two deploys of the CNCL-BDI repo, for a tester's (re-)test list.
#
# Usage: tickets-since.sh [BASE] [HEAD]
#   BASE  commit-ish that is deployed now (default: the bdi/asr revision in the newest release
#         commit for ENV on origin/main; with none, the newest ENV/* tag; the choice is printed)
#   HEAD  commit-ish that is (or will be) deployed next (default: origin/main)
#   ENV   env var, the environment to pick BASE for (default: preview; e.g. ENV=dev)
#
# pin-release.sh already writes a `Released tickets:` section (header, then one COMP-<n> per line) into each release commit body (same
# BASE logic, same commit rules, via scripts/release/release-notes.sh); this script is the after-the-fact
# variant, for any HEAD and with the merge structure and a Jira URL.
#
# Prints: the range, history-only merges it excluded, each first-parent merge with its tickets and
# a dirstat, the real ticket set, and a Jira list URL for that set (trim it before sending).
set -euo pipefail

env_ns=${ENV:-preview}
git fetch -q --tags origin

newest_tag() { git tag -l "$env_ns/*" --sort=-refname | head -1; }
# pin-release.sh writes each image's revision into the release commit body; release_baseline reads
# it, walking past commits to the values file that are no release (a hand edit, a comment).
# shellcheck source=../../../../scripts/release/release-baseline.sh
source "$(dirname "${BASH_SOURCE[0]}")/../../../../scripts/release/release-baseline.sh"
released_base() { # -> "<release commit> <revision>" or nothing
  release_baseline origin/main "ctn-deploy/envs/$env_ns/asr.values.yaml" bdi/asr
}
if [ -n "${1:-}" ]; then
  base=$1
  echo "base: $base (given)"
elif found="$(released_base)" && [ -n "$found" ]; then
  release_commit=${found%% *}; base=${found#* }
  note=""
  case "$base" in *-dirty) base=${base%-dirty}; note="; a dirty build of it, so the range is approximate" ;; esac
  echo "base: $base (bdi/asr revision in release commit $(git log -1 --format='%h %s' "$release_commit")$note)"
else
  base="$(newest_tag)"
  [ -n "$base" ] || { echo "no release commit naming a bdi/asr revision and no $env_ns/* tag; pass BASE explicitly" >&2; exit 1; }
  echo "base: $base (newest $env_ns/* tag: no release commit on origin/main names a bdi/asr revision for $env_ns)"
fi
head=${2:-origin/main}

echo "range: $base ($(git rev-parse --short "$base^{commit}")) .. $head ($(git rev-parse --short "$head^{commit}"))"

# A merge whose tree equals its first parent only re-records history (e.g. a branch that was
# squash-merged earlier, then merged for real). Its second parent's commits are not new content.
excludes=()
while read -r m; do
  if git diff --quiet "$m^1" "$m"; then
    excludes+=("$m^2")
    echo "history-only merge excluded: $(git log -1 --format='%h %s' "$m")"
  fi
done < <(git rev-list --merges --first-parent "$base..$head")

not_args=()
[ ${#excludes[@]} -gt 0 ] && not_args=(--not "${excludes[@]}")

echo
echo "== first-parent merges"
while read -r m; do
  echo "--- $(git log -1 --format='%h %ci %s' "$m")"
  if git rev-parse -q --verify "$m^2" >/dev/null; then
    tickets=$(git log --no-merges --format='%s' "$m^1..$m^2" "${not_args[@]}" | grep -oE 'COMP-[0-9]+' | sort -u -t- -k2n | tr '\n' ' ' || true)
    echo "    tickets: ${tickets:-none}"
    git diff --dirstat=files,10 "$m^1" "$m" | sed 's/^/    /'
  fi
done < <(git rev-list --first-parent --reverse "$base..$head")

echo
real=$(git log --no-merges --format='%s' "$base..$head" "${not_args[@]}" | grep -oE 'COMP-[0-9]+' | sort -u -t- -k2n)
naive=$(git log --format='%s' "$base..$head" | grep -oE 'COMP-[0-9]+' | sort -u | wc -l | tr -d ' ')
echo "== real tickets ($(echo "$real" | grep -c . || true); naive log count $naive)"
echo "$real" | tr '\n' ' '
echo

jql="key in ($(echo "$real" | paste -sd, - | sed 's/,/, /g')) ORDER BY key ASC"
echo
echo "== Jira URL (all real tickets; rebuild from the curated list before sending)"
echo "https://topsectorlogistiek.atlassian.net/issues/?jql=$(jq -rn --arg q "$jql" '$q|@uri')"

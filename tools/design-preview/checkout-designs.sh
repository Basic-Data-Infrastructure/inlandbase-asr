#!/usr/bin/env bash
# Checks out every open pull request labelled design-review or design-approved, each in its own
# worktree, and writes the list build.sh reads (DESIGNS_FILE).
#
# Only branches of this repository: a fork's PR is never built. Nothing is installed or run here;
# the PR's code first runs in build.sh, in a step that holds no token.
#
# Usage: GH_TOKEN=<read token> DESIGNS_DIR=<dir> tools/design-preview/checkout-designs.sh
#        writes $DESIGNS_DIR/designs.json; MAX_DESIGNS (default 10) caps the build time
set -euo pipefail

DESIGNS_DIR="${DESIGNS_DIR:?set DESIGNS_DIR}"
MAX_DESIGNS="${MAX_DESIGNS:-10}"
LABELS=(design-review design-approved)

mkdir -p "$DESIGNS_DIR"
# A self-hosted runner keeps the repository between runs, and with it the previous run's worktrees.
git worktree prune
list="[]"
for label in "${LABELS[@]}"; do
  found="$(gh pr list --state open --label "$label" --limit 50 \
    --json number,title,url,headRefOid,isCrossRepository \
    --jq "[.[] | select(.isCrossRepository | not) | del(.isCrossRepository) + {label: \"$label\"}]")"
  list="$(jq -c --argjson f "$found" '. + $f' <<<"$list")"
done

# A PR carrying both labels counts as approved; newest PRs first, so a cap drops the oldest.
list="$(jq -c 'group_by(.number) | map(sort_by(.label == "design-approved") | last) | sort_by(-.number)' <<<"$list")"
total="$(jq length <<<"$list")"
if [ "$total" -gt "$MAX_DESIGNS" ]; then
  echo "::warning::$total labelled designs; only the newest $MAX_DESIGNS are built"
  list="$(jq -c ".[:$MAX_DESIGNS]" <<<"$list")"
fi

# The checkout keeps no credentials (persist-credentials: false), so the fetch carries the token
# itself, through git's environment rather than its command line, and nothing of it is left in
# .git/config for the PR's code to read. A design that cannot be fetched is passed on without a
# checkout, so build.sh lists it as failed and still publishes the rest. The worktree is added with
# GIT_LFS_SKIP_SMUDGE=1: a design's .gitattributes may name an lfs filter, and git-lfs would fetch
# those objects from the LFS server, which this step holds no credential for.
auth="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')"
echo "::add-mask::${auth#AUTHORIZATION: basic }"
out="[]"
for number in $(jq -r '.[].number' <<<"$list"); do
  design="$(jq -c --argjson n "$number" '.[] | select(.number == $n)' <<<"$list")"
  sha="$(jq -r .headRefOid <<<"$design")"
  dir="$DESIGNS_DIR/$number"
  if GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.extraheader GIT_CONFIG_VALUE_0="$auth" \
      git fetch --quiet --no-tags --depth 1 origin "$sha" &&
    GIT_LFS_SKIP_SMUDGE=1 git worktree add --quiet --detach "$dir" "$sha"; then
    echo "design #$number at ${sha:0:9} in $dir"
  else
    echo "::warning::design #$number at ${sha:0:9} could not be checked out"
    dir=""
  fi
  out="$(jq -c --argjson d "$design" --arg dir "$dir" '. + [$d + {dir: $dir}]' <<<"$out")"
done

echo "$out" >"$DESIGNS_DIR/designs.json"
echo "$(jq length <<<"$out") design(s) listed"

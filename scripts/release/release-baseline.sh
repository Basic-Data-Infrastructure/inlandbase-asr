#!/usr/bin/env bash
# Sourced, not run: where an image ran before, read from the release commits of its values file.
#
#   release_baseline <ref> <values-path> <image-repo>
#     ref          commit-ish whose history is walked, newest first
#     values-path  the image's values file, relative to the repository root
#     image-repo   the repository name that opens the image's block, e.g. bdi/asr
#
# Prints "<release commit> <revision>" for the newest commit touching the values file whose body
# carries a block for the image, and nothing when none does. Always returns 0. The revision is
# returned as written, a "-dirty" suffix included; the caller decides what that means.
#
# A "git revert" of a release commit withdraws that release: the walk skips the revert commit and
# the commit it reverts, so the revision the revert restored is the baseline. Reverting the revert
# re-instates the release, because the walk skips the outer revert and the inner one with it. A
# revert of a commit that is no release changes nothing. Reverts are found by the "This reverts
# commit <sha>." line git writes, so a revert whose message was rewritten is not recognised.
#
# A release commit body (written by pin-release.sh) holds one block per image: a line that starts
# "<image-repo> " (its values key follows), then indented lines, one of them "revision: <sha>". A hand
# edit of the file, or a block for another image, is no release of this image, so it is walked past.
# Run from anywhere inside the repository; values-path is always read from its root.

release_baseline() {
  local c body rev withdrawn=" " w
  # ":(top)" anchors the path at the repository root; a bare pathspec is read from the working
  # directory, and from a subdirectory it would match nothing and the baseline would silently vanish.
  for c in $(git rev-list "$1" -- ":(top)$2"); do
    [[ "$withdrawn" == *" $c "* ]] && continue
    body="$(git log -1 --format=%B "$c")"
    if grep -q '^This reverts commit [0-9a-f]\{40\}' <<<"$body"; then
      for w in $(sed -n 's/^This reverts commit \([0-9a-f]\{40\}\).*/\1/p' <<<"$body"); do withdrawn+="$w "; done
      continue
    fi
    rev="$(awk -v r="$3" 'index($0, r " ") == 1 {a=1; next} a && /^[^ ]/ {a=0} a && $1 == "revision:" {print $2; exit}' <<<"$body")"
    [[ -n "$rev" ]] && { echo "$c $rev"; return 0; }
  done
  return 0
}

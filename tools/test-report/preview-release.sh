#!/usr/bin/env bash
# Which release preview runs, per image, from the commits that touched ctn-deploy/envs/preview.
#
# stdin: those commits newest first, each record "<sha>\n<full message>", records separated by \001
#        (the shape `gh api repos/…/commits?path=ctn-deploy/envs/preview --jq` writes in
#        test-reports-publish.yml).
# stdout: key=value lines — asr_version, keycloak_version, api, frontend, admin, keycloak (each image's
#         short source revision). A key is empty when no release in the input names it.
#
# Read per image because pin-release.sh lists only the images whose digest changed: a frontend-only or
# Keycloak-only release says nothing about the others, which still run what an older release pinned.
# ASR and Keycloak are separate release units (TDR-INLANDBASE-0087), so each gets the version of the newest release
# that changed one of its images. A release undone by `git revert` (pin-release.sh's rollback) is
# skipped, so its images resolve to the release before it; a revert that was itself reverted is
# skipped, which leaves the release it once undid in force.
#
# Portable awk only: ubuntu runners default to mawk, which has no gawk match() captures.
set -euo pipefail

awk '
BEGIN {
  RS = "\001"
  key["bdi/asr"] = "api"; key["bdi/asr-frontend"] = "frontend"
  key["bdi/asr-admin-portal"] = "admin"; key["bdi/keycloak"] = "keycloak"
}
{
  sub(/^\n+/, "")
  n = split($0, line, "\n")
  if (n < 2) next
  sha = line[1]; subject = line[2]

  # A rollback is known by the body git revert writes, not by its subject: the commit-msg hook allows a
  # reworded `revert(<ticket>): …` subject as well as the default `Revert "…"`.
  is_revert = 0
  for (i = 3; i <= n; i++) {
    if (line[i] ~ /^This reverts commit [0-9a-f]+/) {
      is_revert = 1
      if (sha in reverted) continue
      t = line[i]; sub(/^This reverts commit /, "", t); sub(/[^0-9a-f].*$/, "", t)
      reverted[t] = 1
    }
  }
  if (is_revert) next
  if (subject !~ /^[a-z]+\([^)]*\)!?: release preview( |$)/ || (sha in reverted)) next

  version = ""; cur = ""; has_asr = 0; has_kc = 0
  for (i = 3; i <= n; i++) {
    l = line[i]
    if (l ~ /^Version: v[0-9]/) {
      version = l; sub(/^Version: /, "", version); sub(/[ ,].*$/, "", version)
    }
    if (l ~ /^bdi\/[a-z-]+ \(/) {
      split(l, f, " ")
      cur = (f[1] in key) ? key[f[1]] : ""
      if (cur == "keycloak") has_kc = 1; else if (cur != "") has_asr = 1
      continue
    }
    if (l !~ /^ /) cur = ""
    if (cur != "" && l ~ /^ +revision:/ && !(cur in rev)) {
      r = l; sub(/^ +revision: */, "", r)
      rev[cur] = (r ~ /^[0-9a-f]/) ? substr(r, 1, 7) : "unknown"
    }
  }
  if (has_asr && !asr_done) { asr_done = 1; asr_version = version }
  if (has_kc && !kc_done) { kc_done = 1; kc_version = version }
}
END {
  printf "asr_version=%s\nkeycloak_version=%s\n", asr_version, kc_version
  printf "api=%s\nfrontend=%s\nadmin=%s\nkeycloak=%s\n", rev["api"], rev["frontend"], rev["admin"], rev["keycloak"]
}'

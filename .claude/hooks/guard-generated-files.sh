#!/usr/bin/env bash
# Blocks hand edits of files this repo receives from a generator or a vendor sync.
#   .claude/workflows/AfkBuild.js    spliced by the afkbuild repo's
#                                     scripts/vendor-afkbuild.sh --write
#   .claude/skills/atlassian-cli/**  re-synced by the marketplace's
#                                     vendor-into-repo.sh (AGENTS.md)
# A hand edit here "works" until the next splice or sync silently reverts it, and
# it never reaches the source repo where the fix belongs. The files carry no
# "generated" header, so the path decides.
#
# Two arms, because authoring happens through two doors:
#   Edit|Write|MultiEdit -> the target path.
#   Bash                 -> a command segment that WRITES the path: redirect,
#                           tee, sed -i / perl -pi, cp/mv onto it, or an
#                           open(…, 'w'). Reading or copying it elsewhere passes,
#                           and so does a segment that runs one of the two
#                           sanctioned generators.
set -euo pipefail

input="$(cat)"
tool="$(jq -r '.tool_name // empty' <<<"$input")"

protected='\.claude/(workflows/AfkBuild\.js|skills/atlassian-cli/)'

deny() {
  local reason="$1 is generated or vendored output — a hand edit is reverted by the next splice or sync, and never reaches the source.
  .claude/workflows/AfkBuild.js: fix the harness in the afkbuild repo (baseline/AfkBuild.js) or this repo's .claude/afkbuild-profile.md, then re-vendor with scripts/vendor-afkbuild.sh --write. See bdi-core/docs/agents/afkbuild-update.md.
  .claude/skills/atlassian-cli/: fix it in the marketplace plugin and re-sync with vendor-into-repo.sh. See .claude/skills/atlassian-cli/VENDORED.md."
  jq -n --arg r "$reason" \
    '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: $r}}'
  exit 0
}

if [[ "$tool" == "Bash" ]]; then
  command="$(jq -r '.tool_input.command // empty' <<<"$input")"
  grep -Eq "$protected" <<<"$command" || exit 0

  # Judge each command segment on its own: running a sanctioned generator
  # licenses only its own segment, not a sed -i chained after it.
  segments="$(printf '%s\n' "$command" | sed -E 's/&&|\|\||[;&]/\n/g')"
  redirect_onto="(>>?|\\btee\\b([[:space:]]+-a)?)[[:space:]]*[^[:space:]]*$protected"
  in_place="\\b(sed|perl)\\b[^|]*[[:space:]]-[A-Za-z]*i[^[:space:]]*[[:space:]][^|]*$protected"
  copy_onto="\\b(cp|mv|install)\\b[^|]*[[:space:]][^[:space:]]*$protected[^[:space:]]*[[:space:]]*$"
  open_for_write="open\\([^)]*$protected[^)]*['\"][wa]"
  while IFS= read -r seg; do
    grep -Eq "$protected" <<<"$seg" || continue
    grep -Eq 'vendor-(afkbuild|into-repo)\.sh' <<<"$seg" && continue
    # A single-quoted sed/perl script hides flag lookalikes (`sed -n '/ -i/p'`),
    # so it is dropped; double quotes usually wrap a path, so only the quote
    # characters go. A trailing redirection (`2>/dev/null`) follows the
    # destination without saying what is written, so it goes too.
    bare="$(sed -E "s/'[^']*'//g; s/\"//g" <<<"$seg")"
    unredirected="$(sed -E 's/[[:space:]]+[0-9&]*>>?&?[[:space:]]*[^[:space:]]+//g' <<<"$bare")"
    if grep -Eq "$redirect_onto|$open_for_write" <<<"$seg" \
      || grep -Eq "$in_place" <<<"$bare" \
      || grep -Eq "$copy_onto" <<<"$unredirected"; then
      deny "$(grep -Eo "$protected[^[:space:]'\"]*" <<<"$seg" | head -1)"
    fi
  done <<<"$segments"
  exit 0
fi

file="$(jq -r '.tool_input.file_path // empty' <<<"$input")"
[[ -n "$file" ]] || exit 0
grep -Eq "(^|/)$protected" <<<"$file" && deny "$file"
exit 0

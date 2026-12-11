#!/usr/bin/env bash
# Blocks edits that stamp a bare ticket tag — `(COMP-NNN)`, `// COMP-NNN: …` —
# into source.
#   ctn-coding-standards.md "No bare ticket tags" / ctn-project-conventions.md:146.
#   Ticket<->code linkage lives in the commit scope (`fix(COMP-42): ...`) and
#   `git blame`; a bare tag in source is provenance noise that compounds
#   because tickets instruct agents to stamp their number everywhere.
#
# What counts as a tag, and in which files, is the shared matcher in
# .githooks/lib/bare-ticket-tag.sh, which the git pre-commit hook sources too.
# This hook judges a write before it happens; pre-commit judges the staged
# lines, wherever they came from.
#
# Two arms, because authoring happens through two doors:
#   Edit|Write|MultiEdit -> inspect the new content only, so a pre-existing tag
#                           the edit does not touch is never punished.
#   Bash                 -> inspect a command that writes a source file
#                           (heredoc, redirect, tee, sed -i). Without this arm a
#                           `cat > Foo.java <<'EOF'` passes the guard, and auto
#                           mode steers agents towards Bash for file writes. A
#                           branch name (`chore/COMP-NNN-x`) and a commit subject
#                           in the command are not tags.
#
# Escape hatch: put `ticket-tag-ok` on the same line. Fixture data that must
# carry a tag verbatim (a parser test feeding the design-feedback format) is the
# case this exists for — not a comment that would rather keep its address.
set -euo pipefail

# shellcheck source-path=SCRIPTDIR source=../../.githooks/lib/bare-ticket-tag.sh
source "$(dirname "${BASH_SOURCE[0]}")/../../.githooks/lib/bare-ticket-tag.sh"

input="$(cat)"
tool="$(jq -r '.tool_name // empty' <<<"$input")"

# first_tag_line <text> <mask-sed-script> -> the first line of <text> that holds
# a tag, or nothing.
first_tag_line() {
  local text="$1" mask="$2" n
  n="$(printf '%s\n' "$text" | ticket_tag_line_numbers "$mask" | head -1)"
  [[ -n "$n" ]] && printf '%s\n' "$text" | sed -n "${n}p"
  return 0
}

deny() {
  local reason="Bare ticket tag in source (e.g. \"(COMP-123)\" or \"// COMP-123: …\"), on this line:

  $1

Ticket<->code linkage already lives in the commit scope (\`fix(COMP-123): ...\`) and \`git blame\` — drop the marker. This applies to string literals and test titles too, not only comments: a \`describe('X (COMP-42)')\` or an assertion message is still an address. If deleting the number would lose information, the text is under-written: state the missing invariant instead. Genuine fixture data that must carry a tag verbatim can add \`ticket-tag-ok\` on the line. See java-coding-standard / ctn-coding-standards.md \"No bare ticket tags\"."
  jq -n --arg r "$reason" \
    '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: $r}}'
  exit 0
}

if [[ "$tool" == "Bash" ]]; then
  command="$(jq -r '.tool_input.command // empty' <<<"$input")"
  if [[ -z "$command" ]]; then exit 0; fi

  # Only a command that authors a source file is in scope. A `git commit -m
  # "fix(COMP-1110): ..."` carries the tag legitimately and must not trip this.
  grep -Eq "(>>?|\\btee\\b|-i(\\.[A-Za-z]*)?[[:space:]])[^|;&]*\\.($ticket_tag_source_ext)\\b" <<<"$command" || exit 0

  # Commit messages and conventional-commit scopes are linkage, not tags.
  text="$({ grep -Ev '^[[:space:]]*(git|jj)?[[:space:]]*(commit|-m)' <<<"$command" || true; } \
    | { grep -Ev "$ticket_tag_commit_scope_re" || true; })"
  mask="$ticket_tag_branch_mask"
  grep -q 'test-automation/' <<<"$command" && mask="$mask;$ticket_tag_scenario_mask"
  hit="$(first_tag_line "$text" "$mask")"
  if [[ -n "$hit" ]]; then deny "$hit"; fi
  exit 0
fi

file="$(jq -r '.tool_input.file_path // empty' <<<"$input")"
ticket_tag_is_source_path "$file" || exit 0

# New content varies by tool: Write -> content, Edit -> new_string,
# MultiEdit -> every edits[].new_string.
new_content="$(jq -r '
  [ .tool_input.content // empty,
    .tool_input.new_string // empty,
    ((.tool_input.edits // []) | map(.new_string // empty))[]
  ] | join("\n")
' <<<"$input")"

if [[ -z "$new_content" ]]; then exit 0; fi

hit="$(first_tag_line "$new_content" "$(ticket_tag_mask_for_path "$file")")"
if [[ -n "$hit" ]]; then deny "$hit"; fi

exit 0

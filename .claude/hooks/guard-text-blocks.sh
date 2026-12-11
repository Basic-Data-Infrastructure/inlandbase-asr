#!/usr/bin/env bash
# Blocks edits that build a multi-line string literal by "\n"-spliced concatenation
# in Java sources, steering toward Java text blocks (""").
#   java-coding-standard rule 11 / modern-java.md §6 / checklist "Modern idiom".
# Fires on PreToolUse(Edit|Write|MultiEdit). Inspects only the NEW content being
# written, so it never punishes pre-existing code the edit doesn't touch.
# Denies (exit with permissionDecision=deny) so Claude must rewrite as a text block.
set -euo pipefail

input="$(cat)"
file="$(jq -r '.tool_input.file_path // empty' <<<"$input")"
[[ "$file" == *.java ]] || exit 0

# New content varies by tool: Write -> content, Edit -> new_string,
# MultiEdit -> every edits[].new_string.
new_content="$(jq -r '
  [ .tool_input.content // empty,
    .tool_input.new_string // empty,
    ((.tool_input.edits // []) | map(.new_string // empty))[]
  ] | join("\n")
' <<<"$input")"

[[ -z "$new_content" ]] && exit 0

# Anti-pattern: a string literal ending in \n joined with + to another string
# literal ("a\n" + "b") or continued on the next line ("a\n" +<EOL>).
# Requiring a string on the right side avoids flagging "msg\n" + variable.
if grep -Eq '\\n" *\+ *("|$)' <<<"$new_content"; then
  reason="Multi-line string built by \"\\n\"-spliced concatenation. Use a Java text block (\"\"\") instead — it stays readable and diff-friendly. See java-coding-standard rule 11 / references/modern-java.md §6. Example:

String query = \"\"\"
        SELECT id, name
        FROM account
        WHERE active = true\"\"\";"
  jq -n --arg r "$reason" \
    '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: $r}}'
  exit 0
fi

exit 0

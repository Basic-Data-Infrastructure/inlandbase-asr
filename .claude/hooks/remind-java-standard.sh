#!/usr/bin/env bash
# Reminds Claude to load the java-coding-standard skill so it is not an afterthought.
# Fires on two events, once per session (shared marker):
#   - PreToolUse(Edit|Write|MultiEdit) when a .java file is touched  -> code generation
#   - UserPromptSubmit when the prompt looks like a code review       -> reviewing
# Non-blocking: only injects additionalContext, never denies.
set -euo pipefail

input="$(cat)"
event="$(jq -r '.hook_event_name // empty' <<<"$input")"
session="$(jq -r '.session_id // "nosession"' <<<"$input")"
marker="${TMPDIR:-/tmp}/claude-java-standard-${session}"

# Already reminded this session -> stay silent.
[[ -f "$marker" ]] && exit 0

relevant=0
case "$event" in
  PreToolUse)
    file="$(jq -r '.tool_input.file_path // empty' <<<"$input")"
    [[ "$file" == *.java ]] && relevant=1
    ;;
  UserPromptSubmit)
    prompt="$(jq -r '.prompt // empty' <<<"$input" | tr '[:upper:]' '[:lower:]')"
    # review-shaped intent; the skill self-decides if Java is actually involved
    if grep -Eq 'review|critique|is this (code )?(any )?good|clean (this )?up|refactor|code smell|maintainable' <<<"$prompt"; then
      relevant=1
    fi
    ;;
esac

[[ "$relevant" -eq 0 ]] && exit 0
touch "$marker"

msg="This session involves Java authoring or review. Before proceeding, invoke the java-coding-standard skill (Skill tool) and apply it as you write/review. Skip only if the work is non-Java or pure build/config."

jq -n --arg ev "$event" --arg ctx "$msg" \
  '{hookSpecificOutput: {hookEventName: $ev, additionalContext: $ctx}}'

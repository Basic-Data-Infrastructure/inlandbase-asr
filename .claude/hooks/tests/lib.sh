#!/usr/bin/env bash
# Shared helpers for the hook case matrices. Source it from a test-*.sh file.
#
# A case feeds one PreToolUse payload to one hook and asserts the decision:
#   expect_deny  <label> <payload-json>
#   expect_allow <label> <payload-json>
# Payload builders keep each case to one readable line:
#   bash_payload   <command>
#   write_payload  <file_path> <content>
#   edit_payload   <file_path> <new_string>
#   multiedit_payload <file_path> <new_string>...
#
# `allow` means the hook printed no deny decision AND exited 0 — a hook that
# crashes on a clean input fails the case instead of passing silently.

HOOKS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pass=0
fail=0

bash_payload() { jq -cn --arg c "$1" '{tool_name: "Bash", tool_input: {command: $c}}'; }
write_payload() { jq -cn --arg f "$1" --arg c "$2" '{tool_name: "Write", tool_input: {file_path: $f, content: $c}}'; }
edit_payload() { jq -cn --arg f "$1" --arg s "$2" '{tool_name: "Edit", tool_input: {file_path: $f, old_string: "x", new_string: $s}}'; }
multiedit_payload() {
  local f="$1"; shift
  jq -cn --arg f "$f" '$ARGS.positional | {tool_name: "MultiEdit", tool_input: {file_path: $f, edits: map({old_string: "x", new_string: .})}}' --args "$@"
}

# run_hook <payload> -> sets $decision to deny|allow|error
run_hook() {
  local out rc
  out="$(printf '%s' "$1" | "$HOOKS_DIR/$HOOK" 2>&1)" && rc=0 || rc=$?
  if [[ $rc -ne 0 ]]; then
    decision=error
  elif grep -q '"permissionDecision": *"deny"' <<<"$out"; then
    decision=deny
  else
    decision=allow
  fi
}

check() {
  local want="$1" label="$2" payload="$3"
  run_hook "$payload"
  if [[ "$decision" == "$want" ]]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    printf '  FAIL [%s] want %s, got %s\n' "$label" "$want" "$decision"
  fi
}

expect_deny() { check deny "$@"; }
expect_allow() { check allow "$@"; }

summary() {
  printf '%s: %d/%d\n' "$HOOK" "$pass" "$((pass + fail))"
  [[ $fail -eq 0 ]]
}

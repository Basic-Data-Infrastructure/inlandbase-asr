#!/usr/bin/env bash
# Case matrix for guard-review-delegation.sh.
HOOK=guard-review-delegation.sh
source "$(dirname "$0")/lib.sh"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# Transcript lines, one JSON object each.
user() { jq -cn --arg c "$1" '{type: "user", message: {role: "user", content: $c}}'; }
skill() { jq -cn --arg s "$1" '{type: "assistant", message: {content: [{type: "tool_use", name: "Skill", input: {skill: $s}}]}}'; }
tool_result() { jq -cn '{type: "user", message: {role: "user", content: [{type: "tool_result", content: "ok"}]}}'; }
transcript() { local f="$tmp/t$RANDOM.jsonl"; printf '%s\n' "$@" >"$f"; echo "$f"; }

agent_payload() { # <description> <transcript> [tool_name]
  jq -cn --arg d "$1" --arg t "$2" --arg n "${3:-Agent}" \
    '{tool_name: $n, transcript_path: $t, tool_input: {description: $d, prompt: "Read BRIEF.md and follow it."}}'
}

ask="$(user 'kick off reviews using mattpocock-skills:code-review and security-review')"
no_skill="$(transcript "$ask")"
with_skill="$(transcript "$ask" "$(skill mattpocock-skills:code-review)" "$(tool_result)")"
with_security="$(transcript "$ask" "$(skill security-review)")"
stale_skill="$(transcript "$(skill mattpocock-skills:code-review)" "$(user 'review the next batch of PRs')")"
after_notification="$(transcript "$ask" "$(skill mattpocock-skills:code-review)" "$(user '<task-notification>agent done</task-notification>')")"
after_compaction="$(transcript "$ask" "$(skill security-review)" "$(user 'This session is being continued from a previous conversation')")"
slash_command="$(transcript "$(user '<command-message>x</command-message> <command-name>/mattpocock-skills:code-review</command-name>')")"
other_skill="$(transcript "$ask" "$(skill simplify)")"

# --- must deny: a PR review spawned with no review skill since the user spoke ---
expect_deny "Review PR <n>, no skill" "$(agent_payload 'Review PR 1199 COMP-2307' "$no_skill")"
expect_deny "Security review #<n>, no skill" "$(agent_payload 'Security review #1180' "$no_skill")"
expect_deny "review of pull request <n>" "$(agent_payload 'Independent review of pull request 1198' "$no_skill")"
expect_deny "Review release script PR <n>" "$(agent_payload 'Review release script PR 1198' "$no_skill")"
expect_deny "legacy Task tool name" "$(agent_payload 'Review PR 1199' "$no_skill" Task)"
expect_deny "skill ran before the user's latest message" "$(agent_payload 'Review PR 1199' "$stale_skill")"
expect_deny "an unrelated skill does not count" "$(agent_payload 'Review PR 1199' "$other_skill")"

# --- must allow ---
expect_allow "code-review ran since the user spoke" "$(agent_payload 'Standards review #1180' "$with_skill")"
expect_allow "security-review ran since the user spoke" "$(agent_payload 'Security review #1180' "$with_security")"
expect_allow "a task notification does not restart the window" "$(agent_payload 'Spec review #1180' "$after_notification")"
expect_allow "a compaction summary does not restart the window" "$(agent_payload 'Spec review #1180' "$after_compaction")"
expect_allow "user typed the slash command" "$(agent_payload 'Spec review #1180' "$slash_command")"
expect_allow "review comments, not a review" "$(agent_payload 'Check #1149 review comments' "$no_skill")"
expect_allow "PRs with no number" "$(agent_payload 'Audit review feedback remaining PRs' "$no_skill")"
expect_allow "not a review" "$(agent_payload 'Fix double build in #1180' "$no_skill")"
expect_allow "preview is not review" "$(agent_payload 'Preview deploy PR 1198' "$no_skill")"
expect_allow "no transcript" "$(agent_payload 'Review PR 1199' "$tmp/missing.jsonl")"
expect_allow "not an Agent call" "$(bash_payload 'echo Review PR 1199')"

summary

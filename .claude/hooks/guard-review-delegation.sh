#!/usr/bin/env bash
# Denies spawning a pull-request review agent unless mattpocock-skills:code-review
# or security-review ran in this session since the user's last message.
#
# Both review skills start their own agents, and a subagent cannot start agents.
# Handed to a subagent, a review degrades into one hand-done pass that still
# reads like a full review. On 2026-11-15 an orchestrator wrote its own brief and
# spawned seven "Review PR <n>" agents; none ran a review skill, and the prompts
# never named one, so a guard on the prompt text alone could not have fired.
# This guard keys on structure instead: the spawn's description names a PR
# review, and the transcript shows no review-skill invocation since the user
# last spoke. The skills' own fan-out ("Standards review #1180") comes after
# their Skill call, so it passes.
#
# See .claude/skills/review-sweep/SKILL.md.
set -euo pipefail

input="$(cat)"
tool="$(jq -r '.tool_name // empty' <<<"$input")"
[[ "$tool" == "Agent" || "$tool" == "Task" ]] || exit 0

desc="$(jq -r '.tool_input.description // empty' <<<"$input")"
# "review" followed, within the same phrase, by a PR reference: "Review PR 1199",
# "Security review #1180", "review of pull request 12". "Check #1149 review
# comments" and "Audit review feedback remaining PRs" carry no PR number after
# the word and pass.
shopt -s nocasematch
pr_review='(^|[^[:alpha:]])review(er|ing)?([^[:alpha:]][^.]{0,40})?(([^[:alpha:]]|^)pr|pull request|#)[[:space:]#]*[0-9]+'
[[ "$desc" =~ $pr_review ]] || exit 0
shopt -u nocasematch

transcript="$(jq -r '.transcript_path // empty' <<<"$input")"
# No transcript to inspect: nothing to judge, so do not block.
[[ -n "$transcript" && -r "$transcript" ]] || exit 0

# Walk the recent transcript in order. A typed user message (a plain string
# that is not a notification, a peer message or a compaction summary) restarts
# the window; a review-skill invocation, as a Skill tool call or a typed slash
# command, marks it satisfied.
satisfied="$(tail -n 4000 "$transcript" | jq -rn '
  def review_skill: test("^(mattpocock-skills:)?(code-review|security-review)$");
  def typed_user:
    .type == "user" and (.isMeta | not) and (.message.content | type) == "string"
    and (.message.content | test("^(<task-notification|<cross-session-message|<local-command|<bash-|Another Claude session|This session is being continued)") | not);
  reduce (inputs | select(type == "object")) as $e (false;
    if ($e | typed_user) then
      ($e.message.content | test("<command-name>/(mattpocock-skills:)?(code-review|security-review)</command-name>"))
    elif $e.type == "assistant" and any($e.message.content[]?;
           .type == "tool_use" and .name == "Skill" and ((.input.skill // "") | review_skill)) then
      true
    else . end)' 2>/dev/null || echo true)"

[[ "$satisfied" == "true" ]] && exit 0

jq -n --arg d "$desc" '{hookSpecificOutput: {hookEventName: "PreToolUse",
  permissionDecision: "deny",
  permissionDecisionReason: ("review-sweep skill: \"" + $d + "\" is a pull-request review, and neither mattpocock-skills:code-review nor security-review ran since the user last spoke. Both skills start their own agents and a subagent cannot start agents, so a delegated review silently becomes one hand-done pass. Invoke both skills here with the Skill tool, one PR at a time; they spawn the review agents themselves. Give subagents the follow-up work instead: fixes and tickets (.claude/skills/review-sweep/SKILL.md §3-4).")}}'
exit 0

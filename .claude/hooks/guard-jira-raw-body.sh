#!/usr/bin/env bash
# Routes every Jira comment/description write through the atlassian-cli skill's
# jira-publish.py, and every ticket read through its jira-read.py.
#
# Why a blanket deny, not a flag check: acli converts neither Markdown nor wiki
# markup, leaves ticket keys as dead text, and reports success either way. The
# old version of this hook only refused inline --body/--description, so a
# hand-built ADF file passed with --body-file slipped through (2026-12-01).
# jira-publish.py and jira-read.py call acli from inside Python, so their own
# acli calls never reach this hook: anything it sees was typed by an agent.
#
# Left alone on purpose: transition, assign, edit --labels/--summary, link,
# search, and view without the comment field (the documented read-back of a
# description or label write).
set -euo pipefail

input="$(cat)"
tool="$(jq -r '.tool_name // empty' <<<"$input")"
[[ "$tool" == "Bash" ]] || exit 0

payload="$(jq -r '.tool_input.command // empty' <<<"$input")"
# Join backslash-continued lines so a command split over lines still matches.
payload="${payload//$'\\\n'/ }"

# acli or an acli-<site> wrapper (acli-comp), at a command position; ( and
# the backtick cover command substitution.
acli='(^|[;&|(`[:space:]])acli(-[a-zA-Z0-9]+)?[[:space:]]+jira[[:space:]]+workitem[[:space:]]+'
args='([[:space:]][^;&|]*)?[[:space:]]'

deny() {
  jq -n --arg r "$1" '{hookSpecificOutput: {hookEventName: "PreToolUse",
    permissionDecision: "deny", permissionDecisionReason: $r}}'
  exit 0
}

skill='Load the atlassian-cli skill first (Skill "atlassian-cli"). P=.claude/skills/atlassian-cli/scripts.'

if grep -Eq "${acli}comment[[:space:]]+(create|edit)([[:space:]]|$)" <<<"$payload"; then
  deny "Direct acli comment writes are blocked: acli stores Markdown as literal characters, leaves ticket keys unlinked and reports success anyway, and a hand-built ADF --body-file skips all of the skill's checks. $skill Write the comment as Markdown, then: ACLI=acli-comp python3 \$P/jira-publish.py comment COMP-<n> note.md (dry run), then again with --apply; the last line must be OK:."
fi
if grep -Eq "${acli}comment[[:space:]]+update([[:space:]]|$)" <<<"$payload"; then
  deny "Direct acli comment updates are blocked. $skill jira-publish.py has no update subcommand: post a new comment with jira-publish.py comment ... --apply instead. If the existing comment really must change, write Markdown, convert it with python3 \$P/md-to-adf.py note.md > note.adf.json, show the user, and ask them to allow the one 'comment update --body-adf note.adf.json' call (its --body-file is plain text only)."
fi
if grep -Eq "${acli}create(-bulk)?([[:space:]]|$)" <<<"$payload"; then
  deny "Direct acli workitem create is blocked: it stores Markdown as characters, reads nothing back, and a re-run files a duplicate. $skill Use: ACLI=acli-comp python3 \$P/jira-publish.py create COMP spec.md --type Taak --summary '...' [--labels a,b] [--parent COMP-<n>] (dry run), then --apply; the new key is in the OK: line."
fi
if grep -Eq "${acli}edit${args}--description" <<<"$payload"; then
  deny "Direct acli description edits are blocked: they skip Markdown->ADF conversion, key linking, the size guard and the 'Original description' backup. $skill Use: ACLI=acli-comp python3 \$P/jira-publish.py description COMP-<n> spec.md (dry run), then --apply."
fi
if grep -Eq "${acli}comment[[:space:]]+list([[:space:]]|$)" <<<"$payload" \
   || grep -Eq "${acli}view${args}--fields[=[:space:]]+[^[:space:]]*comment" <<<"$payload"; then
  deny "Reading comments through acli is blocked: comment list drops whole list and quote nodes, and view --fields comment returns raw ADF trees. $skill Read tickets with: ACLI=acli-comp python3 \$P/jira-read.py COMP-<n> [COMP-<m> ...] for fields, links, description and every comment as Markdown in one call."
fi

exit 0

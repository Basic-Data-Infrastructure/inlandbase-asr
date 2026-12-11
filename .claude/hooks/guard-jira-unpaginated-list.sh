#!/usr/bin/env bash
# Blocks `acli`/`acli-comp` LIST reads that carry no row-count control.
#
# Every acli list command silently truncates — 30 rows for `workitem search`
# and `project list`, 50 for `workitem comment list` and `board search` — with
# no total, no notice, and with `--json` a bare array that looks complete.
# The failure this guard exists to stop is a real thing reported as absent:
# an agent searches for a ticket, label or link, gets a truncated page that
# does not contain it, and tells the user it does not exist.
#
# The atlassian-cli skill documents all of this, but a skill only helps once
# it is invoked; this hook fires whether or not anyone loaded it.
#
# Safe and unblocked: --paginate (fetch all), --limit N (deliberate cap),
# --count (asking for the total, not the rows). Single-item reads
# (`workitem view COMP-1`) are not list commands and never match.
set -euo pipefail

input="$(cat)"
tool="$(jq -r '.tool_name // empty' <<<"$input")"
[[ "$tool" == "Bash" ]] || exit 0

payload="$(jq -r '.tool_input.command // empty' <<<"$input")"

# Match the whole invocation shape in ONE command segment — the acli token, the
# product, and the truncating subcommand, contiguously.
#
# Matching "an acli token somewhere" AND "a list subcommand somewhere" in the
# command string is far too loose: any prose mentioning acli and the words
# "comment list" trips it. That false-fired on 2026-09-10 against a `gh pr
# create` heredoc whose body merely *described* this hook. Prose that talks
# about acli is exactly what writing this guard up produces, so the loose form
# would have made the guard unusable.
#
# ( and a backtick are in the leading class so command substitution —
# x=$(acli-comp jira workitem search ...) — is still caught.
LIST_CMD='acli(-[a-zA-Z0-9]+)?[[:space:]]+(jira[[:space:]]+(workitem[[:space:]]+(search|comment[[:space:]]+list)|project[[:space:]]+list|board[[:space:]]+search|sprint[[:space:]]+list)|confluence[[:space:]]+space[[:space:]]+list)'

# Judge each command SEGMENT on its own: a control flag counts only on the acli
# invocation it controls, so `search; search --paginate` is denied and
# `search --paginate; view X` passes. A `\`-continued command is joined into one
# line first. A `|` inside a quoted JQL splits the invocation from its trailing
# flags, which denies a correct read rather than allowing a truncating one.
joined="$(awk '{ if (sub(/\\$/, "")) printf "%s ", $0; else print }' <<<"$payload")"
segments="$(printf '%s\n' "$joined" | sed -E 's/&&|\|\||[;|&]/\n/g')"

hit=""
while IFS= read -r seg; do
  grep -Eq "(^|[(\`[:space:]])$LIST_CMD" <<<"$seg" || continue
  # A row-count control on that same command makes the truncation deliberate.
  # `)` and a backtick close a command substitution right after the flag.
  grep -Eq '(^|[[:space:]])--(paginate|limit|count)([[:space:]]|=|[)`]|$)' <<<"$seg" && continue
  hit="$seg"
  break
done <<<"$segments"

[[ -n "$hit" ]] || exit 0

jq -n '{hookSpecificOutput: {hookEventName: "PreToolUse",
  permissionDecision: "deny",
  permissionDecisionReason: "atlassian-cli skill: this acli list read has no --paginate, --limit or --count, so it is SILENTLY TRUNCATED — 30 rows for workitem search / project list, 50 for comment list / board search — with no total and no notice. With --json you get a bare array that looks complete. If you are checking whether a ticket, label, comment or link EXISTS, a truncated page that omits it is not evidence of absence, and reporting it as absent is the exact failure this guard prevents. Re-run with --paginate (fetch everything), or --limit N if you genuinely want the top N, or --count for just the total. An exactly-round 30 or 50 results is a red flag, not a coincidence. Also: use acli-comp, never bare acli — bare acli is not pinned to topsectorlogistiek.atlassian.net and fails with a misleading Issue does not exist or you do not have permission to see it."}}'
exit 0

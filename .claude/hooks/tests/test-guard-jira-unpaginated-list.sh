#!/usr/bin/env bash
# Case matrix for guard-jira-unpaginated-list.sh.
HOOK=guard-jira-unpaginated-list.sh
source "$(dirname "$0")/lib.sh"

nl=$'\n'
s='acli-comp jira workitem search --jql "project = COMP"'

# --- must deny: a truncating list read with no row-count control ---
expect_deny "bare search" "$(bash_payload "$s --csv")"
expect_deny "comment list" "$(bash_payload "acli-comp jira workitem comment list --key COMP-1 --json")"
expect_deny "command substitution" "$(bash_payload "x=\$($s --json)")"
expect_deny "control only on a LATER command" "$(bash_payload "$s --csv; acli-comp jira workitem search --jql k --paginate")"
expect_deny "control only on an EARLIER command" "$(bash_payload "$s --paginate; $s --csv")"
expect_deny "control on a piped consumer, not on acli" "$(bash_payload "$s --json | jq --paginate")"
expect_deny "flag lookalike --paginated" "$(bash_payload "$s --paginated")"

# --- must allow ---
expect_allow "--paginate at end of line" "$(bash_payload "$s --csv --paginate")"
expect_allow "--limit N" "$(bash_payload "$s --limit 5")"
expect_allow "--count" "$(bash_payload "$s --count")"
expect_allow "--limit=N" "$(bash_payload "$s --limit=5")"
expect_allow "--paginate; then another command" "$(bash_payload "$s --csv --paginate; acli-comp jira workitem view X --json")"
expect_allow "--paginate; in a for loop" "$(bash_payload "for k in A B; do acli-comp jira workitem search --jql \"key = \$k\" --paginate; done")"
expect_allow "--paginate; then git log" "$(bash_payload "$s --paginate; git log --oneline")"
expect_allow "--paginate&& chained" "$(bash_payload "$s --paginate&& echo ok")"
expect_allow "--paginate) in substitution" "$(bash_payload "x=\$($s --paginate)")"
expect_allow "--paginate| piped" "$(bash_payload "$s --json --paginate| jq length")"
expect_allow "multi-line, python on the next line" "$(bash_payload "$s --paginate; acli-comp jira workitem view X --json | python3 -c 'import json${nl}print(1)'")"
expect_allow "backslash-continued command, --paginate last" "$(bash_payload "acli-comp jira workitem search \\${nl}  --jql k \\${nl}  --paginate")"
expect_allow "single-item view" "$(bash_payload "acli-comp jira workitem view COMP-1 --json")"
expect_allow "prose about the guard" "$(bash_payload "gh pr create --body 'the acli comment list read truncates'")"

summary

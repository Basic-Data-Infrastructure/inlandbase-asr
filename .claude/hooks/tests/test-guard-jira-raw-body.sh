#!/usr/bin/env bash
# Case matrix for guard-jira-raw-body.sh.
HOOK=guard-jira-raw-body.sh
source "$(dirname "$0")/lib.sh"

nl=$'\n'
w='acli-comp jira workitem'

# --- must deny: direct writes of rich text ---
expect_deny "comment create inline body" "$(bash_payload "$w comment create --key COMP-1 --body 'x'")"
expect_deny "comment create --body-file (hand-built ADF)" "$(bash_payload "$w comment create --key COMP-1 --body-file /tmp/c.json")"
expect_deny "comment update --body-adf" "$(bash_payload "$w comment update --key COMP-1 --id 9 --body-adf /tmp/c.json")"
expect_deny "workitem create" "$(bash_payload "$w create --project COMP --type Taak --summary s --description d")"
expect_deny "workitem create-bulk" "$(bash_payload "$w create-bulk --from-csv x.csv")"
expect_deny "edit --description-file" "$(bash_payload "$w edit --key COMP-1 --description-file d.json --yes")"
expect_deny "edit --description inline" "$(bash_payload "$w edit --key COMP-1 --yes --description 'x'")"
expect_deny "bare acli" "$(bash_payload "acli jira workitem comment create --key COMP-1 --body-file c.json")"
expect_deny "command substitution" "$(bash_payload "x=\$($w comment create --key COMP-1 --body-file c.json)")"
expect_deny "backtick substitution" "$(bash_payload "x=\`$w comment create --key COMP-1 --body-file c.json\`")"
expect_deny "after another command" "$(bash_payload "cd /tmp && $w comment create --key COMP-1 --body-file c.json")"
expect_deny "backslash-continued" "$(bash_payload "acli-comp jira workitem \\${nl}  comment create --key COMP-1 --body-file c.json")"

# --- must deny: reads that mangle comments ---
expect_deny "comment list" "$(bash_payload "$w comment list --key COMP-1 --json --paginate")"
expect_deny "view --fields with comment" "$(bash_payload "$w view COMP-1 --fields summary,status,comment --json")"
expect_deny "view --fields=comment" "$(bash_payload "$w view COMP-1 --json --fields=comment")"

# --- must allow ---
expect_allow "jira-publish.py comment" "$(bash_payload "ACLI=acli-comp python3 .claude/skills/atlassian-cli/scripts/jira-publish.py comment COMP-1 n.md --apply")"
expect_allow "jira-publish.py create" "$(bash_payload "ACLI=acli-comp python3 .claude/skills/atlassian-cli/scripts/jira-publish.py create COMP s.md --type Taak --summary s --apply")"
expect_allow "jira-read.py" "$(bash_payload "ACLI=acli-comp python3 .claude/skills/atlassian-cli/scripts/jira-read.py COMP-1 COMP-2")"
expect_allow "transition" "$(bash_payload "$w transition --key COMP-1 --status Done --yes")"
expect_allow "edit --labels" "$(bash_payload "$w edit --key COMP-1 --labels a,b --yes")"
expect_allow "edit --summary" "$(bash_payload "$w edit --key COMP-1 --summary 'New title' --yes")"
expect_allow "view description read-back" "$(bash_payload "$w view COMP-1 --json --fields description")"
expect_allow "view default" "$(bash_payload "$w view COMP-1 --json")"
expect_allow "search" "$(bash_payload "$w search --jql 'key = COMP-1' --fields key,labels --csv --paginate")"
expect_allow "link create" "$(bash_payload "$w link create --out COMP-2 --in COMP-1 --type Blocks --yes")"
expect_allow "help" "$(bash_payload "$w comment --help")"
expect_allow "md-to-adf" "$(bash_payload "python3 .claude/skills/atlassian-cli/scripts/md-to-adf.py n.md > n.adf.json")"
expect_allow "git commit" "$(bash_payload "git commit -m 'chore(COMP-1): x'")"

summary

#!/usr/bin/env bash
# Case matrix for guard-commit-attribution.sh.
#   .claude/hooks/tests/test-guard-commit-attribution.sh
set -uo pipefail
. "$(dirname "$0")/lib.sh"
HOOK=guard-commit-attribution.sh

repo="$(cd "$HOOKS_DIR/../.." && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/guard-commit.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
git -C "$scratch" init -q other
other="$scratch/other"
export CLAUDE_PROJECT_DIR="$repo"

# bash_in <cwd> <command> -> a Bash payload whose session cwd is <cwd>
bash_in() { jq -cn --arg c "$2" --arg d "$1" '{tool_name: "Bash", tool_input: {command: $c}, cwd: $d}'; }

ok='git commit -m "fix(COMP-42): add null check" -m "Archived rows returned null."'

# This repository: the rules apply.
expect_allow "scoped subject" "$(bash_in "$repo" "$ok")"
expect_deny  "no ticket scope" "$(bash_in "$repo" 'git commit -m "fix: add null check" -m "Why."')"
expect_deny  "ticket only in the body" "$(bash_in "$repo" 'git commit -m "fix: add null check" -m "Seen on COMP-42."')"
expect_deny  "ticket only in a path" "$(bash_in "$repo" 'cd .claude/worktrees/COMP-42 && git commit -m "fix: x" -m "Why."')"
expect_deny  "AI trailer" "$(bash_in "$repo" 'git commit -m "fix(COMP-42): x" -m "Co-Authored-By: Claude <noreply@anthropic.com>"')"
expect_allow "not a commit" "$(bash_in "$repo" 'git status')"

# Another repository: its own conventions and git hooks govern, so step aside.
expect_allow "cd into another repo" "$(bash_in "$repo" "cd $other && git commit -m \"test: no ticket here\" -m \"Why.\"")"
expect_allow "git -C another repo" "$(bash_in "$repo" "git -C $other commit -m \"test: no ticket here\"")"
expect_allow "quoted cd into another repo" "$(bash_in "$repo" "cd '$other' && git commit -m \"test: x\"")"
expect_allow "session cwd already in another repo" "$(bash_in "$other" 'git commit -m "test: x"')"

# Back into this repository, or somewhere unresolvable: the rules still apply.
expect_deny  "cd into another repo, then git -C back here" "$(bash_in "$repo" "cd $other && git -C $repo commit -m \"fix: x\"")"
expect_deny  "cd into this repo's own subdirectory" "$(bash_in "$repo" 'cd docs && git commit -m "fix: x"')"
expect_deny  "unresolvable target is treated as this repo" "$(bash_in "$repo" 'cd /nonexistent/dir && git commit -m "fix: x"')"
expect_deny  "AI trailer, this repo's own worktree path" "$(bash_in "$repo" "git -C $repo/.claude commit -m \"fix(COMP-1): x\" -m \"Generated with a tool\"")"

summary

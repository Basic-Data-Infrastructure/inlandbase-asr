#!/usr/bin/env bash
# Case matrix for .githooks/commit-msg: each case writes a message file and
# asserts the hook's verdict. Cases run as a human (agent markers unset) unless
# they pass CLAUDECODE=1 / AI_AGENT=... as extra env.
#   .githooks/tests/test-commit-msg.sh
set -uo pipefail

hook="$(cd "$(dirname "$0")/.." && pwd)/commit-msg"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/commit-msg-test.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
pass=0
fail=0

# check <want: pass|fail> <label> <printf-message> [env...]
check() {
  local want="$1" label="$2" got
  printf "$3" > "$scratch/msg"
  shift 3
  if env -u CLAUDECODE -u AI_AGENT "$@" "$BASH" "$hook" "$scratch/msg" >"$scratch/out" 2>&1; then got=pass; else got=fail; fi
  if [ "$got" = "$want" ]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    printf '  FAIL [%s] want %s, got %s\n' "$label" "$want" "$got"
    sed 's/^/      /' "$scratch/out"
  fi
}

check pass "scoped subject with body" 'fix(COMP-42): add null check\n\nThe lookup returned null for archived rows.\n'
check fail "no ticket scope" 'fix: add null check\n'
check fail "Claude co-author trailer" 'chore(COMP-1): bump\n\nWhy.\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\n'
check fail "lower-case trailer, other agent" 'chore(COMP-1): bump\n\nco-authored-by: GitHub Copilot <copilot@github.com>\n'
check fail "Generated-with footer" 'chore(COMP-1): bump\n\nGenerated with Claude Code\n'
check fail "trailer on a merge commit" "Merge branch 'x' into y\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n"
check pass "human co-author" 'feat(COMP-7): pair on intake\n\nWhy.\n\nCo-Authored-By: Jane Doe <jane@example.com>\n'
check pass "trailer only in a git comment line" 'chore(COMP-1): bump\n\nWhy.\n# Co-Authored-By: Claude <noreply@anthropic.com>\n'

# An agent's commit needs a WHY body; a human's does not.
check pass "human, subject only" 'fix(COMP-42): add null check\n'
check fail "agent (CLAUDECODE), subject only" 'fix(COMP-42): add null check\n' CLAUDECODE=1
check fail "agent (AI_AGENT), subject only" 'fix(COMP-42): add null check\n' AI_AGENT=claude-code_agent
check fail "agent, body is only a trailer" 'fix(COMP-42): add null check\n\nRefs: #12\n' CLAUDECODE=1
check fail "agent, body is only git comments" 'fix(COMP-42): add null check\n\n# Please enter the commit message\n' CLAUDECODE=1
check pass "agent, with a body" 'fix(COMP-42): add null check\n\nArchived rows returned null.\n' CLAUDECODE=1
check pass "agent, merge commit without a body" "Merge branch 'test/COMP-42-x' into feat/COMP-42\n" CLAUDECODE=1

printf 'commit-msg: %d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
